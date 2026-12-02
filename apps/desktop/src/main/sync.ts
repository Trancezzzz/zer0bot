import { createCipheriv, createDecipheriv, randomBytes, scryptSync } from 'node:crypto';
import type { Db } from './db';

/**
 * End-to-end encrypted sync. Every record is encrypted on this device with a key derived from the
 * user's sync passphrase; the server only stores ciphertext it can't read. Changes are found via
 * the trigger-filled `sync_changes` log, so nothing in the app has to remember to mark them.
 */

export type SyncKind = 'bot' | 'conversation' | 'project' | 'prompt' | 'memory' | 'knowledge';

/** A knowledge source as synced: its row, files and extracted text (no vectors; each device embeds its own). */
export interface KnowledgeRecord {
  row: Record<string, unknown>;
  files: Record<string, unknown>[];
  chunks: { file_id: string; location: string | null; text: string }[];
}

/** shortcut: knowledge text past this is left out of the synced copy; chunk it across records if people hit it. */
const MAX_KNOWLEDGE_TEXT = 8_000_000;

/** What the server stores per record (user_id is added by the server from the session). */
export interface RemoteRecord {
  kind: SyncKind;
  id: string;
  /** When this version was made (ms). The server keeps the newest per record. */
  updatedAt: number;
  deleted: boolean;
  /** base64(iv | tag | AES-256-GCM(json)); null for deletions. */
  ciphertext: string | null;
}

export interface SyncRemote {
  push(records: RemoteRecord[]): Promise<void>;
  /** Records changed after `cursor` (null = everything), oldest first, and the new cursor. */
  pull(cursor: string | null): Promise<{ records: RemoteRecord[]; cursor: string | null }>;
}

// --- Crypto ----------------------------------------------------------------------------------

const CHECK = 'zer0bot-sync-v1';

/** scrypt(passphrase, per-user random salt) → 32-byte AES key. */
export const deriveKey = (passphrase: string, salt: Buffer) => scryptSync(passphrase.normalize('NFKC'), salt, 32, { N: 1 << 15, maxmem: 64 * 1024 * 1024 });

export function seal(key: Buffer, plain: string, aad: string): string {
  const iv = randomBytes(12);
  const c = createCipheriv('aes-256-gcm', key, iv);
  c.setAAD(Buffer.from(aad)); // binds the ciphertext to its record: it can't be swapped onto another one
  const body = Buffer.concat([c.update(plain, 'utf8'), c.final()]);
  return Buffer.concat([iv, c.getAuthTag(), body]).toString('base64');
}

export function open(key: Buffer, sealed: string, aad: string): string {
  const b = Buffer.from(sealed, 'base64');
  const d = createDecipheriv('aes-256-gcm', key, b.subarray(0, 12));
  d.setAAD(Buffer.from(aad));
  d.setAuthTag(b.subarray(12, 28));
  return Buffer.concat([d.update(b.subarray(28)), d.final()]).toString('utf8');
}

/** A fresh salt + verifier for a new sync passphrase (stored on the server, not secret). */
export function newKeyMaterial(passphrase: string) {
  const salt = randomBytes(16);
  const key = deriveKey(passphrase, salt);
  return { key, salt: salt.toString('base64'), check: seal(key, CHECK, 'check') };
}

/** Derives the key on another device and verifies the passphrase against the stored check. */
export function unlock(passphrase: string, salt: string, check: string): Buffer {
  const key = deriveKey(passphrase, Buffer.from(salt, 'base64'));
  try {
    if (open(key, check, 'check') === CHECK) return key;
  } catch {
    /* fall through */
  }
  throw new Error('Wrong sync passphrase.');
}

// --- Local state ---------------------------------------------------------------------------

const TABLE: Record<SyncKind, string> = { bot: 'personas', conversation: 'conversations', project: 'projects', prompt: 'prompts', memory: 'memories', knowledge: 'knowledge_sources' };
/** Parents first, so foreign keys resolve when a batch is applied. */
const ORDER: SyncKind[] = ['project', 'bot', 'prompt', 'memory', 'conversation', 'knowledge'];

type Row = Record<string, unknown>;

export function createSync(
  db: Db,
  remote: SyncRemote,
  store: { cursor: () => string | null; setCursor: (c: string | null) => void },
  /** Applies a knowledge source from another device (null = deleted there). Runs with change logging off. */
  onKnowledge?: (id: string, data: KnowledgeRecord | null) => void,
) {
  const sqlite = db.sqlite;
  const columns = new Map<string, Set<string>>();
  const colsOf = (table: string) => {
    let c = columns.get(table);
    if (!c) columns.set(table, (c = new Set((sqlite.prepare(`PRAGMA table_info(${table})`).all() as { name: string }[]).map((r) => r.name))));
    return c;
  };

  /** Current local state of an entity as plain JSON (null = gone, undefined = not ours to push). */
  function snapshot(kind: SyncKind, id: string): string | null | undefined {
    const row = sqlite.prepare(`SELECT * FROM ${TABLE[kind]} WHERE id = ?`).get(id) as Row | undefined;
    if (!row) return null;
    const data: Row = { row };
    if (kind === 'conversation') data['messages'] = sqlite.prepare('SELECT * FROM messages WHERE conversation_id = ? ORDER BY created_at').all(id);
    if (kind === 'knowledge') {
      if (row['synced']) return undefined; // another device's copy: that device owns it
      data['files'] = sqlite.prepare('SELECT * FROM knowledge_files WHERE source_id = ?').all(id);
      let total = 0;
      data['chunks'] = (sqlite.prepare('SELECT c.file_id, c.location, c.text FROM knowledge_chunks c JOIN knowledge_files f ON f.id = c.file_id WHERE f.source_id = ? ORDER BY c.id').all(id) as KnowledgeRecord['chunks']).filter(
        (c) => (total += c.text.length) <= MAX_KNOWLEDGE_TEXT,
      );
    }
    return JSON.stringify(data);
  }

  /** Latest local change time per entity that hasn't been pushed yet. */
  const pendingClocks = () =>
    new Map((sqlite.prepare('SELECT kind, entity_id AS id, MAX(changed_at) AS at FROM sync_changes GROUP BY kind, entity_id').all() as { kind: string; id: string; at: number }[]).map((r) => [`${r.kind}:${r.id}`, r.at]));
  const exists = (table: string, id: unknown) => id != null && !!sqlite.prepare(`SELECT 1 FROM ${table} WHERE id = ?`).get(id);

  /** Insert-or-update by primary key. Unknown columns (from a newer app version) are skipped. */
  function upsert(table: string, row: Row) {
    const known = colsOf(table);
    const cols = Object.keys(row).filter((c) => known.has(c));
    const set = cols.filter((c) => c !== 'id').map((c) => `${c} = excluded.${c}`).join(', ');
    sqlite.prepare(`INSERT INTO ${table} (${cols.join(', ')}) VALUES (${cols.map((c) => `@${c}`).join(', ')}) ON CONFLICT(id) DO ${set ? `UPDATE SET ${set}` : 'NOTHING'}`).run(Object.fromEntries(cols.map((c) => [c, row[c]])));
  }

  function apply(key: Buffer, records: RemoteRecord[]) {
    const sorted = [...records].sort((a, b) => ORDER.indexOf(a.kind) - ORDER.indexOf(b.kind));
    sqlite.pragma('defer_foreign_keys = ON');
    sqlite.transaction(() => {
      sqlite.prepare('UPDATE sync_flags SET applying = 1 WHERE id = 0').run();
      try {
        for (const r of sorted) {
          if (!TABLE[r.kind]) continue;
          if (r.kind === 'knowledge') {
            onKnowledge?.(r.id, r.deleted || !r.ciphertext ? null : (JSON.parse(open(key, r.ciphertext, `knowledge:${r.id}`)) as KnowledgeRecord));
            continue;
          }
          if (r.deleted || !r.ciphertext) {
            sqlite.prepare(`DELETE FROM ${TABLE[r.kind]} WHERE id = ?`).run(r.id);
            continue;
          }
          const data = JSON.parse(open(key, r.ciphertext, `${r.kind}:${r.id}`)) as { row: Row; messages?: Row[] };
          if (r.kind === 'conversation') {
            // Links to things deleted on this device: a chat without its bot is dropped, a missing project is cleared.
            if (data.row['persona_id'] != null && !exists('personas', data.row['persona_id'])) continue;
            if (!exists('projects', data.row['project_id'])) data.row['project_id'] = null;
          }
          upsert(TABLE[r.kind], data.row);
          if (r.kind === 'conversation') {
            sqlite.prepare('DELETE FROM messages WHERE conversation_id = ?').run(r.id);
            for (const m of data.messages ?? []) upsert('messages', m);
          }
        }
      } finally {
        sqlite.prepare('UPDATE sync_flags SET applying = 0 WHERE id = 0').run();
      }
    })();
  }

  return {
    /** Unsynced local changes (distinct entities). */
    pending: () => (sqlite.prepare('SELECT COUNT(DISTINCT kind || entity_id) AS n FROM sync_changes').get() as { n: number }).n,

    /**
     * Pull everyone else's changes (skipping records this device changed more recently), then push
     * this device's. Each record carries the time of its change; the server keeps the newest.
     * shortcut: whole-record newest-wins, so two devices editing the same chat between syncs keep only
     * the later edit (and a cascade from deleting a project counts as an edit). Merge per field/message if that bites.
     */
    async sync(key: Buffer): Promise<{ pushed: number; pulled: number }> {
      let cursor = store.cursor();
      const incoming: RemoteRecord[] = [];
      for (;;) {
        const page = await remote.pull(cursor);
        incoming.push(...page.records);
        if (!page.records.length || page.cursor === cursor) break;
        cursor = page.cursor;
      }
      const local = pendingClocks();
      const newer = incoming.filter((r) => !((local.get(`${r.kind}:${r.id}`) ?? -Infinity) > r.updatedAt));
      if (newer.length) apply(key, newer);
      store.setCursor(cursor);

      const maxSeq = (sqlite.prepare('SELECT MAX(seq) AS s FROM sync_changes').get() as { s: number | null }).s;
      const changed = sqlite.prepare('SELECT kind, entity_id AS id, MAX(changed_at) AS at FROM sync_changes WHERE seq <= ? GROUP BY kind, entity_id').all(maxSeq ?? 0) as { kind: SyncKind; id: string; at: number }[];
      const out: RemoteRecord[] = changed.flatMap(({ kind, id, at }) => {
        const json = snapshot(kind, id);
        if (json === undefined) return [];
        return [json ? { kind, id, updatedAt: at, deleted: false, ciphertext: seal(key, json, `${kind}:${id}`) } : { kind, id, updatedAt: at, deleted: true, ciphertext: null }];
      });
      // Up to 100 records or ~8 MB per request (knowledge records can be large).
      for (let batch: RemoteRecord[] = [], size = 0, i = 0; i < out.length; i++) {
        batch.push(out[i]!);
        size += out[i]!.ciphertext?.length ?? 0;
        if (batch.length === 100 || size > 8_000_000 || i === out.length - 1) {
          await remote.push(batch);
          batch = [];
          size = 0;
        }
      }
      if (maxSeq !== null) sqlite.prepare('DELETE FROM sync_changes WHERE seq <= ?').run(maxSeq);
      return { pushed: out.length, pulled: newer.length };
    },
  };
}

export type Sync = ReturnType<typeof createSync>;
