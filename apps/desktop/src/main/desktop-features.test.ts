import { mkdtempSync, readdirSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { createAttachmentStore } from './attachments';
import { findDeepLink, parseDeepLink } from './deeplink';
import { strToU8, zipSync } from 'fflate';
import { extractText } from './extract';

describe('deep links', () => {
  it('parses chat, new and quick links', () => {
    expect(parseDeepLink('zer0bot://chat/abc-123')).toEqual({ kind: 'chat', conversationId: 'abc-123' });
    expect(parseDeepLink('zer0bot://new?bot=Coder&prompt=hi%20there')).toEqual({ kind: 'new', bot: 'Coder', prompt: 'hi there' });
    expect(parseDeepLink('zer0bot://auth/callback?code=abc-123_X')).toEqual({ kind: 'auth', code: 'abc-123_X', error: undefined });
    expect(parseDeepLink('zer0bot://auth/callback?code=bad%20code%3Cx%3E')).toEqual({ kind: 'auth', code: undefined, error: undefined });
    expect(parseDeepLink('zer0bot://auth/callback?error=access_denied&error_description=User%20cancelled')).toMatchObject({ kind: 'auth', error: 'User cancelled' });
    expect(parseDeepLink('zer0bot://auth/elsewhere')).toBeNull();
    expect(parseDeepLink('zer0bot://quick')).toEqual({ kind: 'quick', prompt: undefined });
  });
  it('rejects other schemes, unknown actions and unsafe ids', () => {
    expect(parseDeepLink('https://chat/abc')).toBeNull();
    expect(parseDeepLink('zer0bot://delete/everything')).toBeNull();
    expect(parseDeepLink('zer0bot://chat/../../etc')).toBeNull();
    expect(parseDeepLink('not a url')).toBeNull();
  });
  it('finds the link among command-line args', () => {
    expect(findDeepLink(['electron.exe', '.', 'zer0bot://quick'])).toBe('zer0bot://quick');
    expect(findDeepLink(['electron.exe', '--hidden'])).toBeUndefined();
  });
});

describe('attachment store', () => {
  const png = Buffer.from('89504e470d0a1a0a', 'hex').toString('base64');

  it('saves images as files and resolves them back to inline parts', async () => {
    const dir = mkdtempSync(join(tmpdir(), 'zer0bot-att-'));
    const store = createAttachmentStore(dir);
    const ref = store.saveImage('a.png', 'image/png', png);
    expect(readdirSync(dir)).toEqual([`${ref.attachmentId}.png`]);
    expect(store.resolve([ref, { type: 'text', text: 'hi' }, { type: 'notice', message: 'x' }])).toEqual([
      { type: 'image', mimeType: 'image/png', data: png },
      { type: 'text', text: 'hi' },
    ]);
    const res = await store.serve(`zfile://${ref.attachmentId}.png/`);
    expect(res.status).toBe(200);
    expect(res.headers.get('content-type')).toBe('image/png');
  });

  it('refuses bad types and path tricks', async () => {
    const store = createAttachmentStore(mkdtempSync(join(tmpdir(), 'zer0bot-att-')));
    expect(() => store.saveImage('x.svg', 'image/svg+xml', png)).toThrow(/Unsupported/);
    expect((await store.serve('zfile://../../secrets.png')).status).toBe(404);
    expect((await store.serve('zfile://not-a-uuid.png')).status).toBe(404);
  });
});

describe('extractText', () => {
  it('reads text and code files, refuses binaries', async () => {
    expect(await extractText('notes.md', 'text/markdown', Buffer.from('# Hi\r\nthere'))).toEqual({ text: '# Hi\nthere', truncated: false });
    expect((await extractText('main.py', '', Buffer.from('print(1)'))).text).toBe('print(1)');
    await expect(extractText('song.mp3', 'audio/mpeg', Buffer.from([1, 2, 3]))).rejects.toThrow(/Can't read/);
  });

  it('reads code files of any kind, extensionless project files and notebooks', async () => {
    expect((await extractText('Dockerfile', '', Buffer.from('FROM node:22'))).text).toBe('FROM node:22');
    expect((await extractText('main.zig', 'application/octet-stream', Buffer.from('const std = @import("std");'))).text).toContain('@import');
    expect((await extractText('notes.weird', '', Buffer.from('plain text, unknown extension'))).text).toBe('plain text, unknown extension');
    await expect(extractText('blob.bin', '', Buffer.from([0, 1, 2, 3, 0, 255, 254]))).rejects.toThrow(/binary/);
    const nb = JSON.stringify({ metadata: { kernelspec: { language: 'python' } }, cells: [{ cell_type: 'markdown', source: ['# Title'] }, { cell_type: 'code', source: 'x = 1\nprint(x)' }] });
    expect((await extractText('analysis.ipynb', '', Buffer.from(nb))).text).toBe('# Title\n\n```python\nx = 1\nprint(x)\n```');
  });

  it('reads a zipped project: tree first, text files, skips dependencies and oversized files', async () => {
    const zip = zipSync({
      'app/src/index.ts': strToU8('export const answer = 42;'),
      'app/README.md': strToU8('# My app'),
      'app/node_modules/lib/index.js': strToU8('ignored'),
      'app/logo.png': new Uint8Array([137, 80, 78, 71, 0, 0, 0, 13, 1, 2, 3]),
      'app/package-lock.json': strToU8('{}'),
      'app/huge.txt': new Uint8Array(2_000_000).fill(97),
    });
    const { text } = await extractText('project.zip', 'application/zip', Buffer.from(zip));
    expect(text).toMatch(/^Zip archive: 5 files \(2 read as text, 2 binary or lock files listed only, 1 too large or too many to read\)\./);
    expect(text).toContain('=== app/README.md ===\n# My app');
    expect(text).toContain('=== app/src/index.ts ===\nexport const answer = 42;');
    expect(text).toContain('app/logo.png'); // listed in the tree
    expect(text).not.toContain('ignored');
    expect(text.indexOf('app/README.md ===')).toBeLessThan(text.indexOf('app/src/index.ts ===')); // shallow files first
  });

  it('reads PowerPoint slides and Excel sheets', async () => {
    const pptx = zipSync({
      'ppt/slides/slide2.xml': strToU8('<p:sld><a:p><a:r><a:t>Second</a:t></a:r></a:p></p:sld>'),
      'ppt/slides/slide1.xml': strToU8('<p:sld><a:p><a:r><a:t>Hello </a:t></a:r><a:r><a:t>&amp; welcome</a:t></a:r></a:p><a:p><a:r><a:t>Line 2</a:t></a:r></a:p></p:sld>'),
    });
    expect((await extractText('deck.pptx', '', Buffer.from(pptx))).text).toBe('[Slide 1]\nHello & welcome\nLine 2\n\n[Slide 2]\nSecond');
    const xlsx = zipSync({
      'xl/sharedStrings.xml': strToU8('<sst><si><t>Name</t></si><si><t>Ada</t></si></sst>'),
      'xl/worksheets/sheet1.xml': strToU8('<worksheet><sheetData><row r="1"><c r="A1" t="s"><v>0</v></c><c r="B1" t="inlineStr"><is><t>Score</t></is></c></row><row r="2"><c r="A2" t="s"><v>1</v></c><c r="B2"><v>42</v></c></row></sheetData></worksheet>'),
    });
    expect((await extractText('data.xlsx', '', Buffer.from(xlsx))).text).toBe('[Sheet 1]\nName\tScore\nAda\t42');
  });
});
