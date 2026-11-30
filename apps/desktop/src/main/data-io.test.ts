import { existsSync, mkdtempSync, readdirSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import Database from 'better-sqlite3';
import { describe, expect, it } from 'vitest';
import { createAttachmentStore } from './attachments';
import { createBotService } from './bot-service';
import { applyPendingRestore, chatFile, createBackup, decrypt, encrypt, insertChats, isEncrypted, packChat, parseChats, parseImport, stageRestore } from './data-io';
import { openDatabase } from './db';
import { credentials, messages } from './db/schema';
import { createProviderService } from './providers-service';
import { createSecretStore } from './secrets';

const migrations = join(import.meta.dirname, '../../drizzle');
const PNG = 'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==';

function setup(file = ':memory:') {
  const db = openDatabase(file, migrations);
  const dir = mkdtempSync(join(tmpdir(), 'z0-io-'));
  const att = createAttachmentStore(join(dir, 'attachments'));
  const cipher = { isAvailable: () => true, encrypt: (s: string) => Buffer.from(s), decrypt: (b: Buffer) => b.toString() };
  const bots = createBotService(db, createProviderService(db, createSecretStore(db, cipher)), att);
  const bot = bots.create({ name: 'Tester', avatar: '🤖', color: '#00E5FF', systemPrompt: 'hi', pinned: false });
  return { db, dir, att, bot };
}

describe('chat export / import', () => {
  it('round-trips a branched chat with an image through a .zer0bot archive', () => {
    const { db, att, bot } = setup();
    const img = att.saveImage('dot.png', 'image/png', PNG);
    const chat = insertChats(db, bot.id, [
      {
        title: 'Branchy',
        activeLeafId: 'a2',
        messages: [
          { id: 'u1', parentId: null, role: 'user', content: [{ type: 'text', text: 'hello' }, img], providerId: null, modelId: null, createdAt: 1 },
          { id: 'a1', parentId: 'u1', role: 'assistant', content: [{ type: 'text', text: 'one' }], providerId: 'p', modelId: 'm', createdAt: 2 },
          { id: 'a2', parentId: 'u1', role: 'assistant', content: [{ type: 'text', text: 'two' }], providerId: 'p', modelId: 'm', createdAt: 3 },
        ],
      },
    ], new Map(), att.dir);
    // No image bytes supplied → placeholder text instead of a dangling ref.
    expect(JSON.stringify(chatFile(db, chat[0]!).messages[0]!.content)).toContain('[image: dot.png]');

    // Now a chat that really references the stored image.
    const file = chatFile(db, chat[0]!);
    file.messages[0]!.content = [{ type: 'text', text: 'hello' }, img];
    const zip = packChat(file, att.dir);
    const parsed = parseImport(zip);
    expect(parsed.images.size).toBe(1);

    const target = setup();
    const [id] = insertChats(target.db, target.bot.id, parsed.chats, parsed.images, target.att.dir);
    const back = chatFile(target.db, id!);
    expect(back.messages).toHaveLength(3);
    expect(back.messages.filter((m) => m.parentId === back.messages[0]!.id)).toHaveLength(2);
    expect(back.messages.find((m) => m.id === back.activeLeafId)!.content).toEqual([{ type: 'text', text: 'two' }]);
    expect(readdirSync(target.att.dir)).toHaveLength(1);
    // Importing twice never collides.
    insertChats(target.db, target.bot.id, parsed.chats, parsed.images, target.att.dir);
    expect(target.db.select().from(messages).all()).toHaveLength(6);
  });

  it('reads ChatGPT and Claude data exports', () => {
    const gpt = [{
      title: 'GPT chat',
      current_node: 'n3',
      mapping: {
        root: { message: null, parent: null },
        sys: { message: { author: { role: 'system' }, content: { parts: [''] } }, parent: 'root' },
        n1: { message: { author: { role: 'user' }, content: { parts: ['Hi'] }, create_time: 1 }, parent: 'sys' },
        n2: { message: { author: { role: 'assistant' }, content: { parts: ['Hello!'] } }, parent: 'n1' },
        n3: { message: { author: { role: 'assistant' }, content: { parts: ['Hey!'] } }, parent: 'n1' },
      },
    }];
    const [g] = parseChats(gpt);
    expect(g!.messages.map((m) => [m.id, m.parentId])).toEqual([['n1', null], ['n2', 'n1'], ['n3', 'n1']]);
    expect(g!.activeLeafId).toBe('n3');

    const claude = [{ name: 'Claude chat', chat_messages: [{ sender: 'human', text: 'Q' }, { sender: 'assistant', text: 'A' }, { sender: 'human', text: '' }] }];
    const [c] = parseChats(claude);
    expect(c!.messages.map((m) => m.role)).toEqual(['user', 'assistant']);
    expect(c!.messages[1]!.parentId).toBe(c!.messages[0]!.id);
    expect(parseChats({ nope: true })).toEqual([]);
  });
});

describe('backup', () => {
  it('encrypts with a password and rejects the wrong one', () => {
    const enc = encrypt(new TextEncoder().encode('secret stuff'), 'correct horse');
    expect(isEncrypted(enc)).toBe(true);
    expect(decrypt(enc, 'correct horse').toString()).toBe('secret stuff');
    expect(() => decrypt(enc, 'wrong password')).toThrow(/Wrong password/);
  });

  it('drops key ciphertexts, carries keys only when given, and restores on next launch', async () => {
    const dir = mkdtempSync(join(tmpdir(), 'z0-bk-'));
    const s = setup(join(dir, 'zer0bot.db'));
    s.db.insert(credentials).values({ providerId: 'openai', ciphertext: Buffer.from('x'), masked: 'sk-…x' }).run();
    s.att.saveImage('a.png', 'image/png', PNG);
    const zip = await createBackup(s.db.sqlite, s.att.dir, dir, { openai: 'sk-test' });

    const userData = mkdtempSync(join(tmpdir(), 'z0-restore-'));
    writeFileSync(join(userData, 'zer0bot.db'), 'old');
    expect(() => stageRestore(new Uint8Array([1, 2, 3]), userData)).toThrow(/backup/);
    stageRestore(zip, userData);
    expect(applyPendingRestore(userData)).toEqual({ openai: 'sk-test' });
    expect(existsSync(join(userData, 'restore-pending'))).toBe(false);
    expect(readdirSync(join(userData, 'attachments'))).toHaveLength(1);
    const restored = new Database(join(userData, 'zer0bot.db'));
    expect(restored.prepare('SELECT count(*) n FROM credentials').get()).toEqual({ n: 0 });
    expect((restored.prepare('SELECT count(*) n FROM personas').get() as { n: number }).n).toBeGreaterThan(0);
    restored.close();
    expect(applyPendingRestore(userData)).toBeNull();
  });
});
