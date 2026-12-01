import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { readFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { basename, join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { openDatabase } from './db';
import { createAttachmentStore } from './attachments';
import { createBotService } from './bot-service';
import { extractText } from './extract';
import { createKnowledge, knowledgeContext, type Embedder } from './knowledge';
import { createProviderService } from './providers-service';
import { createSecretStore } from './secrets';

/** Deterministic bag-of-words "embedding" so vector search can be tested without a model. */
function hashEmbed(text: string): number[] {
  const v = new Array<number>(64).fill(0);
  for (const w of text.toLowerCase().match(/[a-z]{3,}/g) ?? []) {
    let h = 0;
    for (const ch of w) h = (h * 31 + ch.charCodeAt(0)) >>> 0;
    v[h % 64]! += 1;
  }
  const norm = Math.hypot(...v) || 1;
  return v.map((x) => x / norm);
}

function setup(withEmbeddings = true) {
  const db = openDatabase(':memory:', join(import.meta.dirname, '../../drizzle'));
  const secrets = createSecretStore(db, { isAvailable: () => true, encrypt: (s) => Buffer.from(s), decrypt: (b) => b.toString() });
  const bots = createBotService(db, createProviderService(db, secrets), createAttachmentStore(mkdtempSync(join(tmpdir(), 'zer0bot-att-'))));
  bots.create({ name: 'Coder', color: '#7C6CF2', systemPrompt: 'You are Coder.' });
  let embedCalls = 0;
  const embedder: Embedder = {
    model: () => (withEmbeddings ? 'builtin/hash' : null),
    embed: async (_m, texts) => ((embedCalls += texts.length), texts.map(hashEmbed)),
  };
  const changes: string[] = [];
  const k = createKnowledge({
    db,
    embedder,
    extract: async (p) => (await extractText(basename(p), '', await readFile(p))).text,
    onChange: (botId) => changes.push(botId),
  });
  return { db, k, botId: bots.list()[0]!.id, changes, embedCalls: () => embedCalls };
}

function sampleFolder() {
  const dir = mkdtempSync(join(tmpdir(), 'zer0bot-kb-'));
  writeFileSync(join(dir, 'refunds.md'), '# Refund policy\nCustomers can get a full refund within 30 days of purchase if the product is unused.');
  writeFileSync(join(dir, 'shipping.md'), '# Shipping\nOrders ship within two business days. International delivery takes one to three weeks.');
  writeFileSync(join(dir, 'photo.png'), 'not text');
  mkdirSync(join(dir, 'node_modules'));
  writeFileSync(join(dir, 'node_modules', 'junk.md'), 'refund refund refund');
  return dir;
}

describe('knowledge', () => {
  it('indexes a folder (skipping junk) and finds the right chunk with hybrid search', async () => {
    const ctx = setup();
    const dir = sampleFolder();
    await ctx.k.add(ctx.botId, dir, 'folder');
    await ctx.k.idle();
    const [src] = ctx.k.list(ctx.botId);
    expect(src).toMatchObject({ status: 'ready', files: 2, chunks: 2, semantic: true, stale: false });
    expect(ctx.k.hasKnowledge(ctx.botId)).toBe(true);

    const hits = await ctx.k.search(ctx.botId, 'How many days do I have to get a refund?');
    expect(hits[0]).toMatchObject({ name: 'refunds.md', location: 'Refund policy' });
    expect(hits[0]!.text).toContain('30 days');

    const kc = knowledgeContext(hits)!;
    expect(kc.text).toContain('[1] refunds.md, Refund policy');
    expect(kc.citations[0]!.url).toMatch(/^file:\/\/\/.*refunds\.md$/);
    expect(ctx.k.isKnownFile(join(dir, 'refunds.md'))).toBe(true);
    expect(ctx.k.isKnownFile(join(dir, 'node_modules', 'junk.md'))).toBe(false);
  });

  it('re-indexes only what changed and drops deleted files', async () => {
    const ctx = setup();
    const dir = sampleFolder();
    const id = await ctx.k.add(ctx.botId, dir, 'folder');
    await ctx.k.idle();
    const before = ctx.embedCalls();
    await ctx.k.reindex(id);
    expect(ctx.embedCalls()).toBe(before); // unchanged files are skipped

    writeFileSync(join(dir, 'shipping.md'), '# Shipping\nWe now ship worldwide by drone within one hour, weather permitting.');
    rmSync(join(dir, 'refunds.md'));
    await ctx.k.reindex(id);
    expect(ctx.k.list(ctx.botId)[0]).toMatchObject({ files: 1, chunks: 1 });
    expect((await ctx.k.search(ctx.botId, 'drone delivery'))[0]!.text).toContain('drone');
    expect(await ctx.k.search(ctx.botId, 'refund within 30 days')).not.toContainEqual(expect.objectContaining({ name: 'refunds.md' }));
  });

  it('removing a source leaves no keyword or vector rows behind', async () => {
    const ctx = setup();
    const id = await ctx.k.add(ctx.botId, sampleFolder(), 'folder');
    await ctx.k.idle();
    ctx.k.remove(id);
    const raw = ctx.db.sqlite;
    expect((raw.prepare('SELECT COUNT(*) AS n FROM knowledge_fts').get() as { n: number }).n).toBe(0);
    expect((raw.prepare('SELECT COUNT(*) AS n FROM knowledge_vec_64').get() as { n: number }).n).toBe(0);
    expect(ctx.k.hasKnowledge(ctx.botId)).toBe(false);
    expect(await ctx.k.search(ctx.botId, 'refund')).toEqual([]);
  });

  it('works keyword-only without an embedding model, and reports unreadable files', async () => {
    const ctx = setup(false);
    const dir = mkdtempSync(join(tmpdir(), 'zer0bot-kb-'));
    writeFileSync(join(dir, 'notes.txt'), 'The launch code name is Pendulum and it ships in spring.');
    writeFileSync(join(dir, 'broken.pdf'), 'this is not really a pdf');
    await ctx.k.add(ctx.botId, dir, 'folder');
    await ctx.k.idle();
    const [src] = ctx.k.list(ctx.botId);
    expect(src).toMatchObject({ semantic: false, files: 2, chunks: 1 });
    expect(src!.failedFiles).toEqual([expect.objectContaining({ path: 'broken.pdf' })]);
    expect((await ctx.k.search(ctx.botId, 'what is the launch code name'))[0]!.text).toContain('Pendulum');
  });
});
