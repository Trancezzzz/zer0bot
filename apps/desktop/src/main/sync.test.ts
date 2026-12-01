import { mkdtempSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { createAttachmentStore } from './attachments';
import { createBotService } from './bot-service';
import { openDatabase } from './db';
import { createProviderService } from './providers-service';
import { createSecretStore } from './secrets';
import { createSync, newKeyMaterial, open, seal, unlock, type RemoteRecord, type SyncRemote } from './sync';

/** In-memory stand-in for the server: one row per (kind, id), a monotonic version as cursor. */
function fakeServer() {
  const rows = new Map<string, RemoteRecord & { version: number }>();
  let version = 0;
  const remote: SyncRemote = {
    async push(records) {
      // Like the real server's trigger: an older version never replaces a newer one.
      for (const r of records) if (!((rows.get(`${r.kind}:${r.id}`)?.updatedAt ?? -Infinity) > r.updatedAt)) rows.set(`${r.kind}:${r.id}`, { ...r, version: ++version });
    },
    async pull(cursor) {
      const after = Number(cursor ?? 0);
      const page = [...rows.values()].filter((r) => r.version > after).sort((a, b) => a.version - b.version).slice(0, 2); // tiny pages exercise paging
      return { records: page.map((r) => ({ kind: r.kind, id: r.id, updatedAt: r.updatedAt, deleted: r.deleted, ciphertext: r.ciphertext })), cursor: page.length ? String(page.at(-1)!.version) : cursor };
    },
  };
  return { remote, rows };
}

function device(remote: SyncRemote) {
  const db = openDatabase(':memory:', join(import.meta.dirname, '../../drizzle'));
  const secrets = createSecretStore(db, { isAvailable: () => true, encrypt: (s) => Buffer.from(s), decrypt: (b) => b.toString() });
  const bots = createBotService(db, createProviderService(db, secrets), createAttachmentStore(mkdtempSync(join(tmpdir(), 'z0-sync-'))));
  let cursor: string | null = null;
  const sync = createSync(db, remote, { cursor: () => cursor, setCursor: (c) => (cursor = c) });
  return { db, bots, sync };
}

describe('sync crypto', () => {
  it('round-trips, binds records to their id, and checks the passphrase', () => {
    const m = newKeyMaterial('correct horse battery');
    const sealed = seal(m.key, '{"a":1}', 'bot:1');
    expect(open(m.key, sealed, 'bot:1')).toBe('{"a":1}');
    expect(() => open(m.key, sealed, 'bot:2')).toThrow(); // moved onto another record
    expect(unlock('correct horse battery', m.salt, m.check)).toEqual(m.key);
    expect(() => unlock('wrong', m.salt, m.check)).toThrow(/Wrong sync passphrase/);
  });
});

describe('sync between two devices', () => {
  it('copies bots, chats with messages, projects and deletions, and never echoes pulled changes', async () => {
    const server = fakeServer();
    const { key } = newKeyMaterial('pass phrase one');
    const a = device(server.remote);
    const b = device(server.remote);

    const bot = a.bots.create({ name: 'Coder', color: '#123456', systemPrompt: 'You are Coder.', starters: ['Hi'] });
    const project = a.bots.saveProject({ name: 'Launch', instructions: 'Ship it.', defaultModel: null });
    const { conversationId } = a.bots.open(bot.id);
    a.bots.setProject(conversationId, project.id);
    a.db.sqlite.prepare("INSERT INTO messages (id, conversation_id, parent_id, role, content, created_at) VALUES ('m1', ?, NULL, 'user', '[{\"type\":\"text\",\"text\":\"hello\"}]', 1)").run(conversationId);
    a.db.sqlite.prepare("UPDATE conversations SET active_leaf_id = 'm1', title = 'Greeting' WHERE id = ?").run(conversationId);

    expect((await a.sync.sync(key)).pushed).toBeGreaterThanOrEqual(3);
    // Nothing readable on the server.
    expect([...server.rows.values()].every((r) => !r.ciphertext || !r.ciphertext.includes('Coder'))).toBe(true);

    const pulled = await b.sync.sync(key);
    expect(pulled.pulled).toBeGreaterThanOrEqual(3);
    expect(b.bots.list().map((x) => [x.name, x.starters])).toEqual([['Coder', ['Hi']]]);
    expect(b.bots.conversation(conversationId)).toMatchObject({ title: 'Greeting', project: { name: 'Launch' } });
    expect(b.bots.messages(conversationId).map((m) => m.content)).toEqual([[{ type: 'text', text: 'hello' }]]);
    expect(b.sync.pending()).toBe(0); // applying didn't log changes to push back

    // A local edit newer than what's on the server survives a pull of the older version.
    a.bots.renameConversation(conversationId, 'Local edit on A');
    await a.sync.sync(key);
    expect(a.bots.conversation(conversationId)!.title).toBe('Local edit on A');
    await b.sync.sync(key);
    expect(b.bots.conversation(conversationId)!.title).toBe('Local edit on A');

    // Edit on B; A syncs, then deletes the project; both converge.
    b.bots.renameConversation(conversationId, 'Renamed on B');
    await b.sync.sync(key);
    await a.sync.sync(key);
    a.bots.deleteProject(project.id);
    await a.sync.sync(key);
    await b.sync.sync(key);
    expect(a.bots.conversation(conversationId)!.title).toBe('Renamed on B');
    expect(b.bots.projects()).toEqual([]);
    expect(b.bots.conversation(conversationId)!.project).toBeNull();

    // Deleting the bot removes it (and its chats) everywhere.
    a.bots.delete(bot.id);
    await a.sync.sync(key);
    await b.sync.sync(key);
    expect(b.bots.list()).toEqual([]);
    expect(b.bots.conversation(conversationId)).toBeNull();
  });
});

describe('private chats', () => {
  it('are never listed, logged for sync or kept', async () => {
    const server = fakeServer();
    const { key } = newKeyMaterial('pass phrase one');
    const a = device(server.remote);
    const bot = a.bots.create({ name: 'Coder', color: '#123456', systemPrompt: 'x' });
    await a.sync.sync(key);
    const { conversationId } = a.bots.open(bot.id, false, true);
    a.db.sqlite.prepare("INSERT INTO messages (id, conversation_id, parent_id, role, content, created_at) VALUES ('p1', ?, NULL, 'user', '[{\"type\":\"text\",\"text\":\"secret\"}]', 1)").run(conversationId);
    a.db.sqlite.prepare("UPDATE conversations SET active_leaf_id = 'p1' WHERE id = ?").run(conversationId);
    expect(a.bots.isPrivate(conversationId)).toBe(true);
    expect(a.bots.conversation(conversationId)?.isPrivate).toBe(true);
    expect(a.sync.pending()).toBe(0);
    expect(a.bots.conversations(bot.id).map((c) => c.id)).not.toContain(conversationId);
    expect(a.bots.open(bot.id).conversationId).not.toBe(conversationId); // reopening the bot never lands in it
    a.bots.purgePrivate();
    expect(a.bots.conversation(conversationId)).toBeNull();
    const logged = (a.db.sqlite.prepare('SELECT entity_id AS id FROM sync_changes').all() as { id: string }[]).map((r) => r.id);
    expect(logged).not.toContain(conversationId); // not even a deletion
  });
});

