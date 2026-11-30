import { createHash } from 'node:crypto';
import { existsSync, mkdtempSync, readFileSync, writeFileSync } from 'node:fs';
import { createServer, type Server } from 'node:http';
import type { AddressInfo } from 'node:net';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import type { DownloadState } from '@zer0bot/core';
import { Downloader, type DownloadJob } from './downloader';
import { createLocalEngine } from './engine';

const DATA = Buffer.alloc(256 * 1024, 7).map((_, i) => i % 251);
const SHA = createHash('sha256').update(DATA).digest('hex');
let server: Server;
let base = '';
const ranges: string[] = [];

beforeAll(async () => {
  server = createServer((req, res) => {
    const range = req.headers.range;
    ranges.push(range ?? 'none');
    if (range) {
      const start = Number(/bytes=(\d+)-/.exec(range)![1]);
      res.writeHead(206, { 'content-length': DATA.length - start, 'content-range': `bytes ${start}-${DATA.length - 1}/${DATA.length}` });
      res.end(DATA.subarray(start));
    } else {
      // Send slowly in chunks so a test can pause mid-download.
      res.writeHead(200, { 'content-length': DATA.length });
      let i = 0;
      const tick = setInterval(() => {
        if (i >= DATA.length || res.destroyed) return clearInterval(tick), res.end();
        res.write(DATA.subarray(i, i + 16 * 1024));
        i += 16 * 1024;
      }, 5);
    }
  });
  await new Promise<void>((r) => server.listen(0, '127.0.0.1', r));
  base = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
});
afterAll(() => server.close());

const job = (dir: string, over: Partial<DownloadJob> = {}): DownloadJob => ({
  id: 'm', name: 'Model', url: `${base}/model.gguf`, dest: join(dir, 'm.gguf'), sha256: SHA, size: DATA.length, ...over,
});

describe('Downloader', () => {
  it('downloads, verifies the checksum and reports completion', async () => {
    const dir = mkdtempSync(join(tmpdir(), 'zer0bot-dl-'));
    const done: DownloadJob[] = [];
    const d = new Downloader(() => {}, (j) => done.push(j));
    d.start(job(dir));
    await d.wait('m');
    expect(readFileSync(join(dir, 'm.gguf'))).toEqual(DATA);
    expect(existsSync(join(dir, 'm.gguf.part'))).toBe(false);
    expect(done).toHaveLength(1);
  });

  it('pauses and resumes with an HTTP Range request', async () => {
    const dir = mkdtempSync(join(tmpdir(), 'zer0bot-dl-'));
    let states: DownloadState[] = [];
    const d = new Downloader((s) => (states = s), () => {});
    ranges.length = 0;
    d.start(job(dir));
    await new Promise((r) => setTimeout(r, 30));
    d.pause('m');
    await d.wait('m');
    expect(states[0]?.status).toBe('paused');
    // Pretend some bytes landed, then resume.
    const partial = DATA.subarray(0, 64 * 1024);
    writeFileSync(join(dir, 'm.gguf.part'), partial);
    d.resume('m');
    await d.wait('m');
    expect(ranges.at(-1)).toBe(`bytes=${partial.length}-`);
    expect(readFileSync(join(dir, 'm.gguf'))).toEqual(DATA);
  });

  it('rejects a corrupted download and deletes it', async () => {
    const dir = mkdtempSync(join(tmpdir(), 'zer0bot-dl-'));
    let states: DownloadState[] = [];
    const d = new Downloader((s) => (states = s), () => {});
    d.start(job(dir, { sha256: 'f'.repeat(64) }));
    await d.wait('m');
    expect(states[0]).toMatchObject({ status: 'error', error: expect.stringMatching(/Checksum mismatch/) });
    expect(existsSync(join(dir, 'm.gguf'))).toBe(false);
    expect(existsSync(join(dir, 'm.gguf.part'))).toBe(false);
  });
});

describe('local engine (no model loaded)', () => {
  it('downloads a catalog model using Hugging Face metadata, lists it, and deletes it', async () => {
    const dir = mkdtempSync(join(tmpdir(), 'zer0bot-models-'));
    // Route Hugging Face URLs to the local test server.
    const fakeFetch: typeof fetch = async (input, init) => {
      const url = String(input);
      if (url.startsWith('https://huggingface.co/api/models/')) {
        return Response.json([{ path: 'Qwen2.5-0.5B-Instruct-Q4_K_M.gguf', size: 1, lfs: { oid: SHA, size: DATA.length } }]);
      }
      return fetch(url.replace(/^https:\/\/huggingface\.co\/.*$/, `${base}/model.gguf`), init);
    };
    const engine = createLocalEngine(dir, () => {}, fakeFetch);
    const { id } = await engine.download({ catalogId: 'qwen2.5-0.5b' });
    await engine.waitForDownload(id);
    expect(engine.installed()).toEqual([expect.objectContaining({ id: 'qwen2.5-0.5b', sha256: SHA, source: 'catalog', size: DATA.length })]);
    expect(await engine.provider.listModels({})).toEqual([expect.objectContaining({ id: 'qwen2.5-0.5b', providerId: 'builtin', capabilities: expect.objectContaining({ local: true }) })]);
    await engine.remove(id);
    expect(engine.installed()).toEqual([]);
  });

  it('imports only .gguf files', () => {
    const dir = mkdtempSync(join(tmpdir(), 'zer0bot-models-'));
    const engine = createLocalEngine(dir, () => {});
    const src = join(mkdtempSync(join(tmpdir(), 'zer0bot-src-')), 'My Model.Q4.gguf');
    writeFileSync(src, DATA);
    expect(engine.importFile(src)).toMatchObject({ id: 'my-model-q4', source: 'import', size: DATA.length });
    expect(() => engine.importFile(join(dir, 'notes.txt'))).toThrow(/\.gguf/);
  });
});
