import { createCipheriv, createDecipheriv, randomBytes, scryptSync } from 'node:crypto';
import { existsSync, mkdirSync, readdirSync, readFileSync, renameSync, rmSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import Database from 'better-sqlite3';
import { eq } from 'drizzle-orm';
import { strFromU8, strToU8, unzipSync, zipSync, type Zippable } from 'fflate';
import type { StoredPart } from '@zer0bot/core';
import type { Db } from './db';
import { conversations, messages, personas } from './db/schema';

/** A portable chat: the whole message tree, so branches survive the round trip. */
export interface ChatFile {
  zer0bot: 'chat';
  version: 1;
  title: string;
  bot: { name: string; systemPrompt: string | null };
  activeLeafId: string | null;
  messages: Array<{ id: string; parentId: string | null; role: 'user' | 'assistant' | 'system' | 'tool'; content: StoredPart[]; providerId: string | null; modelId: string | null; createdAt: number }>;
}

/** A conversation parsed from any supported format, before ids are assigned. */
export interface ImportedChat {
  title: string;
  activeLeafId: string | null;
  messages: ChatFile['messages'];
}

const ATT = /^[0-9a-f-]{36}\.(png|jpg|webp|gif)$/;
const extOf: Record<string, string> = { 'image/png': 'png', 'image/jpeg': 'jpg', 'image/webp': 'webp', 'image/gif': 'gif' };

export function chatFile(db: Db, conversationId: string): ChatFile {
  const conv = db.select().from(conversations).where(eq(conversations.id, conversationId)).get();
  if (!conv) throw new Error('Chat not found');
  const bot = conv.personaId ? db.select().from(personas).where(eq(personas.id, conv.personaId)).get() : undefined;
  const rows = db.select().from(messages).where(eq(messages.conversationId, conversationId)).orderBy(messages.createdAt).all();
  return {
    zer0bot: 'chat',
    version: 1,
    title: conv.title,
    bot: { name: bot?.name ?? 'zer0bot', systemPrompt: conv.systemPrompt ?? bot?.systemPrompt ?? null },
    activeLeafId: conv.activeLeafId,
    messages: rows.map((m) => ({ id: m.id, parentId: m.parentId, role: m.role, content: m.content as StoredPart[], providerId: m.providerId, modelId: m.modelId, createdAt: m.createdAt.getTime() })),
  };
}

/** `.zer0bot` archive = zip of chat.json + the image files it references. */
export function packChat(chat: ChatFile, attachmentsDir: string): Uint8Array {
  const files: Zippable = { 'chat.json': strToU8(JSON.stringify(chat)) };
  for (const m of chat.messages)
    for (const p of m.content)
      if (p.type === 'image_ref') {
        const name = `${p.attachmentId}.${extOf[p.mimeType] ?? 'png'}`;
        const src = join(attachmentsDir, name);
        if (ATT.test(name) && existsSync(src)) files[`attachments/${name}`] = readFileSync(src);
      }
  return zipSync(files, { level: 6 });
}

/** Reads any supported file: a .zer0bot archive, zer0bot chat JSON, or a ChatGPT / Claude data export. */
export function parseImport(bytes: Uint8Array): { chats: ImportedChat[]; images: Map<string, Uint8Array> } {
  const images = new Map<string, Uint8Array>();
  let text: string;
  if (bytes[0] === 0x50 && bytes[1] === 0x4b) {
    const z = unzipSync(bytes);
    for (const [k, v] of Object.entries(z)) if (k.startsWith('attachments/') && ATT.test(k.slice(12))) images.set(k.slice(12), v);
    const json = z['chat.json'] ?? z['conversations.json'];
    if (!json) throw new Error('This archive has no chat inside.');
    text = strFromU8(json);
  } else text = strFromU8(bytes);
  let raw: unknown;
  try {
    raw = JSON.parse(text);
  } catch {
    throw new Error("That file isn't valid JSON or a .zer0bot archive.");
  }
  const chats = parseChats(raw);
  if (!chats.length) throw new Error('No chats found in that file.');
  return { chats, images };
}

const textPart = (t: string): StoredPart[] => [{ type: 'text', text: t }];
const roleOf = (r: unknown): 'user' | 'assistant' | null => (r === 'user' || r === 'human' ? 'user' : r === 'assistant' ? 'assistant' : null);

export function parseChats(raw: unknown): ImportedChat[] {
  if (isObj(raw) && raw['zer0bot'] === 'chat' && Array.isArray(raw['messages'])) {
    const c = raw as unknown as ChatFile;
    const msgs = c.messages.filter((m) => isObj(m) && typeof m.id === 'string' && Array.isArray(m.content) && ['user', 'assistant', 'system', 'tool'].includes(m.role));
    return [{ title: String(c.title ?? 'Imported chat').slice(0, 120), activeLeafId: c.activeLeafId ?? null, messages: msgs }];
  }
  if (!Array.isArray(raw)) return [];
  return raw.flatMap((c): ImportedChat[] => {
    if (!isObj(c)) return [];
    // ChatGPT export: a node tree in `mapping`, current branch ends at `current_node`.
    if (isObj(c['mapping'])) {
      const msgs: ChatFile['messages'] = [];
      const kept = new Set<string>();
      const nodes = c['mapping'] as Record<string, { message?: { author?: { role?: string }; content?: { parts?: unknown[] }; create_time?: number } | null; parent?: string | null }>;
      const parentOf = (id: string | null | undefined): string | null => {
        // Skip system/empty nodes by walking up to the nearest kept ancestor.
        while (id && !kept.has(id)) id = nodes[id]?.parent ?? null;
        return id ?? null;
      };
      // Parents first: sort by depth.
      const depth = (id: string) => {
        let d = 0;
        for (let p = nodes[id]?.parent; p && d < 10_000; p = nodes[p]?.parent) d++;
        return d;
      };
      for (const id of Object.keys(nodes).sort((a, b) => depth(a) - depth(b))) {
        const m = nodes[id]?.message;
        const role = roleOf(m?.author?.role);
        const body = (m?.content?.parts ?? []).filter((p): p is string => typeof p === 'string').join('\n').trim();
        if (!role || !body) continue;
        msgs.push({ id, parentId: parentOf(nodes[id]?.parent), role, content: textPart(body), providerId: null, modelId: null, createdAt: (m?.create_time ?? 0) * 1000 });
        kept.add(id);
      }
      const leaf = typeof c['current_node'] === 'string' ? parentOf(c['current_node']) : null;
      return msgs.length ? [{ title: String(c['title'] ?? 'Imported chat').slice(0, 120), activeLeafId: leaf, messages: msgs }] : [];
    }
    // Claude export: a linear `chat_messages` list.
    if (Array.isArray(c['chat_messages'])) {
      const msgs: ChatFile['messages'] = [];
      for (const m of c['chat_messages'] as Array<Record<string, unknown>>) {
        const role = roleOf(m['sender']);
        const body = typeof m['text'] === 'string' ? m['text'].trim() : '';
        if (!role || !body) continue;
        const id = crypto.randomUUID();
        msgs.push({ id, parentId: msgs.at(-1)?.id ?? null, role, content: textPart(body), providerId: null, modelId: null, createdAt: Date.parse(String(m['created_at'] ?? '')) || 0 });
      }
      return msgs.length ? [{ title: String(c['name'] || 'Imported chat').slice(0, 120), activeLeafId: msgs.at(-1)!.id, messages: msgs }] : [];
    }
    return [];
  });
}

/** Inserts chats under `botId` with fresh ids (importing twice never collides). Returns new conversation ids. */
export function insertChats(db: Db, botId: string, chats: ImportedChat[], images: Map<string, Uint8Array>, attachmentsDir: string): string[] {
  const imageIds = new Map<string, string>();
  const remapPart = (p: StoredPart): StoredPart | null => {
    if (p.type !== 'image_ref') return p;
    const name = `${p.attachmentId}.${extOf[p.mimeType] ?? 'png'}`;
    const bytes = images.get(name);
    if (!bytes) return { type: 'text', text: `[image: ${p.name}]` };
    let fresh = imageIds.get(name);
    if (!fresh) {
      fresh = crypto.randomUUID();
      writeFileSync(join(attachmentsDir, `${fresh}.${extOf[p.mimeType] ?? 'png'}`), bytes);
      imageIds.set(name, fresh);
    }
    return { ...p, attachmentId: fresh };
  };
  return db.transaction((tx) =>
    chats.map((chat) => {
      const ids = new Map(chat.messages.map((m) => [m.id, crypto.randomUUID()]));
      const conv = tx.insert(conversations).values({ personaId: botId, title: chat.title, activeLeafId: chat.activeLeafId ? (ids.get(chat.activeLeafId) ?? null) : null }).returning({ id: conversations.id }).get();
      for (const m of chat.messages) {
        tx.insert(messages)
          .values({
            id: ids.get(m.id)!,
            conversationId: conv.id,
            parentId: m.parentId ? (ids.get(m.parentId) ?? null) : null,
            role: m.role,
            content: m.content.map(remapPart).filter((p): p is StoredPart => p !== null),
            providerId: m.providerId,
            modelId: m.modelId,
            createdAt: new Date(m.createdAt || Date.now()),
          })
          .run();
      }
      if (!chat.activeLeafId && chat.messages.length) tx.update(conversations).set({ activeLeafId: ids.get(chat.messages.at(-1)!.id)! }).where(eq(conversations.id, conv.id)).run();
      return conv.id;
    }),
  );
}

// --- Full backup -----------------------------------------------------------------------------

const MAGIC = Buffer.from('Z0BK1');

/** Password backups: scrypt → AES-256-GCM over the whole zip. */
export function encrypt(data: Uint8Array, password: string): Buffer {
  const salt = randomBytes(16);
  const iv = randomBytes(12);
  const c = createCipheriv('aes-256-gcm', scryptSync(password, salt, 32, { N: 1 << 15, maxmem: 64 * 1024 * 1024 }), iv);
  const body = Buffer.concat([c.update(data), c.final()]);
  return Buffer.concat([MAGIC, salt, iv, c.getAuthTag(), body]);
}

export const isEncrypted = (b: Uint8Array) => Buffer.from(b.subarray(0, 5)).equals(MAGIC);

export function decrypt(data: Buffer, password: string): Buffer {
  const salt = data.subarray(5, 21);
  const iv = data.subarray(21, 33);
  const tag = data.subarray(33, 49);
  const d = createDecipheriv('aes-256-gcm', scryptSync(password, salt, 32, { N: 1 << 15, maxmem: 64 * 1024 * 1024 }), iv);
  d.setAuthTag(tag);
  try {
    return Buffer.concat([d.update(data.subarray(49)), d.final()]);
  } catch {
    throw new Error('Wrong password, or the backup is damaged.');
  }
}

/**
 * Snapshot of the database + attachments. Key ciphertexts are machine-bound (safeStorage), so they're
 * always dropped from the copy; a password backup carries the keys as plaintext inside the encrypted zip.
 */
export async function createBackup(sqlite: Database.Database, attachmentsDir: string, tmpDir: string, keys: Record<string, string> | null): Promise<Uint8Array> {
  const tmp = join(tmpDir, `backup-${Date.now()}.db`);
  await sqlite.backup(tmp);
  try {
    const copy = new Database(tmp);
    copy.exec('DELETE FROM credentials');
    copy.exec('VACUUM');
    copy.close();
    const files: Zippable = { 'manifest.json': strToU8(JSON.stringify({ zer0bot: 'backup', version: 1, createdAt: new Date().toISOString() })), 'zer0bot.db': readFileSync(tmp) };
    if (keys) files['keys.json'] = strToU8(JSON.stringify(keys));
    for (const f of existsSync(attachmentsDir) ? readdirSync(attachmentsDir) : []) if (ATT.test(f)) files[`attachments/${f}`] = readFileSync(join(attachmentsDir, f));
    return zipSync(files, { level: 6 });
  } finally {
    rmSync(tmp, { force: true });
  }
}

/** Validates a backup and stages it in `<userData>/restore-pending`; applied on next launch. */
export function stageRestore(bytes: Uint8Array, userData: string): void {
  let z: Record<string, Uint8Array>;
  try {
    z = unzipSync(bytes);
  } catch {
    throw new Error("That isn't a zer0bot backup.");
  }
  const manifest = z['manifest.json'] ? (JSON.parse(strFromU8(z['manifest.json'])) as { zer0bot?: string }) : null;
  if (manifest?.zer0bot !== 'backup' || !z['zer0bot.db']) throw new Error("That isn't a zer0bot backup.");
  const dir = join(userData, 'restore-pending');
  rmSync(dir, { recursive: true, force: true });
  mkdirSync(join(dir, 'attachments'), { recursive: true });
  writeFileSync(join(dir, 'zer0bot.db'), z['zer0bot.db']);
  if (z['keys.json']) writeFileSync(join(dir, 'keys.json'), z['keys.json']);
  for (const [k, v] of Object.entries(z)) if (k.startsWith('attachments/') && ATT.test(k.slice(12))) writeFileSync(join(dir, k), v);
}

/** Called before the database opens. Returns keys to re-encrypt for this machine, if any. */
export function applyPendingRestore(userData: string): Record<string, string> | null {
  const dir = join(userData, 'restore-pending');
  if (!existsSync(join(dir, 'zer0bot.db'))) return null;
  const db = join(userData, 'zer0bot.db');
  for (const f of [db, `${db}-wal`, `${db}-shm`]) rmSync(f, { force: true });
  renameSync(join(dir, 'zer0bot.db'), db);
  const att = join(userData, 'attachments');
  rmSync(att, { recursive: true, force: true });
  renameSync(join(dir, 'attachments'), att);
  const keysFile = join(dir, 'keys.json');
  const keys = existsSync(keysFile) ? (JSON.parse(readFileSync(keysFile, 'utf8')) as Record<string, string>) : null;
  rmSync(dir, { recursive: true, force: true });
  return keys;
}

function isObj(v: unknown): v is Record<string, unknown> {
  return typeof v === 'object' && v !== null && !Array.isArray(v);
}
