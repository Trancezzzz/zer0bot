import { createHash } from 'node:crypto';
import { createReadStream, createWriteStream, existsSync, renameSync, rmSync, statSync } from 'node:fs';
import { Readable } from 'node:stream';
import { pipeline } from 'node:stream/promises';
import type { DownloadState } from '@zer0bot/core';

export interface DownloadJob {
  id: string;
  name: string;
  url: string;
  dest: string;
  /** Lower-case hex sha256 to verify against, or null to skip (e.g. no checksum published). */
  sha256: string | null;
  size: number;
}

/**
 * Resumable, verified downloads. Data streams into `<dest>.part`; pausing aborts the request but
 * keeps the partial file, and resuming continues with an HTTP Range request. When complete the
 * file is hashed and only renamed into place if the SHA-256 matches.
 */
type Entry = { job: DownloadJob; state: DownloadState; ctrl: AbortController | null; done?: Promise<void> };

export class Downloader {
  private jobs = new Map<string, Entry>();

  constructor(
    private readonly onChange: (states: DownloadState[]) => void,
    private readonly onComplete: (job: DownloadJob) => void,
    private readonly fetchImpl: typeof fetch = fetch,
  ) {}

  states(): DownloadState[] {
    return [...this.jobs.values()].map((j) => ({ ...j.state }));
  }

  start(job: DownloadJob): void {
    const existing = this.jobs.get(job.id);
    if (existing && ['downloading', 'verifying'].includes(existing.state.status)) return;
    const part = existsSync(`${job.dest}.part`) ? statSync(`${job.dest}.part`).size : 0;
    const entry: Entry = { job, ctrl: null, state: { id: job.id, name: job.name, received: part, total: job.size, speed: 0, status: 'queued' } };
    this.jobs.set(job.id, entry);
    entry.done = this.run(job.id);
  }

  pause(id: string) {
    const e = this.jobs.get(id);
    if (e?.state.status !== 'downloading') return;
    e.state.status = 'paused';
    e.ctrl?.abort();
    this.emit();
  }

  resume(id: string) {
    const e = this.jobs.get(id);
    if (e && ['paused', 'error'].includes(e.state.status)) this.start(e.job);
  }

  cancel(id: string) {
    const e = this.jobs.get(id);
    if (!e) return;
    e.state.status = 'cancelled';
    e.ctrl?.abort();
    rmSync(`${e.job.dest}.part`, { force: true });
    this.jobs.delete(id);
    this.emit();
  }

  /** Resolves when the current run of `id` settles (for tests). */
  wait(id: string) {
    return this.jobs.get(id)?.done ?? Promise.resolve();
  }

  private emit() {
    this.onChange(this.states());
  }

  private async run(id: string) {
    const e = this.jobs.get(id)!;
    const { job, state } = e;
    const partPath = `${job.dest}.part`;
    e.ctrl = new AbortController();
    state.status = 'downloading';
    this.emit();
    try {
      const offset = existsSync(partPath) ? statSync(partPath).size : 0;
      if (!(job.size && offset >= job.size)) {
        const res = await this.fetchImpl(job.url, { headers: offset ? { Range: `bytes=${offset}-` } : {}, signal: e.ctrl.signal, redirect: 'follow' });
        if (!res.ok || !res.body) throw new Error(`Download failed: HTTP ${res.status}`);
        // 206 = server honoured the range; 200 = it sent the whole file, so start over.
        const append = offset > 0 && res.status === 206;
        state.received = append ? offset : 0;
        const length = Number(res.headers.get('content-length') ?? 0);
        if (length) state.total = state.received + length;

        let lastTick = Date.now();
        let lastBytes = state.received;
        const body = Readable.fromWeb(res.body as import('node:stream/web').ReadableStream);
        body.on('data', (chunk: Buffer) => {
          state.received += chunk.length;
          const now = Date.now();
          if (now - lastTick >= 250) {
            const instant = ((state.received - lastBytes) * 1000) / (now - lastTick);
            state.speed = state.speed ? state.speed * 0.7 + instant * 0.3 : instant;
            lastTick = now;
            lastBytes = state.received;
            this.emit();
          }
        });
        await pipeline(body, createWriteStream(partPath, { flags: append ? 'a' : 'w' }));
      }

      state.status = 'verifying';
      state.speed = 0;
      this.emit();
      if (job.sha256) {
        const hash = createHash('sha256');
        await pipeline(createReadStream(partPath), hash);
        const actual = hash.digest('hex');
        if (actual !== job.sha256.toLowerCase()) {
          rmSync(partPath, { force: true });
          throw new Error('Checksum mismatch: the download was corrupted. Try again.');
        }
      }
      renameSync(partPath, job.dest);
      state.status = 'done';
      state.received = state.total = statSync(job.dest).size;
      this.emit();
      this.jobs.delete(id);
      this.onComplete(job);
    } catch (err) {
      // pause()/cancel() change the status from outside while the request is in flight.
      const now = state.status as DownloadState['status'];
      if (now === 'paused' || now === 'cancelled') return;
      state.status = 'error';
      state.error = err instanceof Error ? err.message : String(err);
      this.emit();
    } finally {
      e.ctrl = null;
    }
  }
}
