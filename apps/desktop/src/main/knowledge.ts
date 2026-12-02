import { watch, type FSWatcher } from 'node:fs';
import { readdir, stat } from 'node:fs/promises';
import { basename, join, relative } from 'node:path';
import { and, eq, inArray } from 'drizzle-orm';
import type { KnowledgeHit, KnowledgeSourceSummary } from '@zer0bot/core';
import { chunkText, ftsQuery, INDEXABLE, reciprocalRankFusion } from '@zer0bot/rag';
import type { Db } from './db';
import type { KnowledgeRecord } from './sync';
import { knowledgeChunks, knowledgeFiles, knowledgeSources } from './db/schema';

export interface Embedder {
  /** Current embedding model ("providerId/modelId"), or null for keyword-only search. */
  model(): string | null;
  embed(model: string, texts: string[], mode: 'document' | 'query'): Promise<number[][]>;
}

const SKIP_DIRS = new Set(['node_modules', '.git', '.svn', '.hg', 'dist', 'build', 'out', '.next', '.venv', 'venv', '__pycache__', 'target']);
const MAX_FILE_BYTES = 30 * 1024 * 1024;
const MAX_FOLDER_FILES = 5000;
const EMBED_BATCH = 16;

/**
 * Knowledge for bots: files and folders are parsed (off the main thread), chunked, embedded and
 * stored in SQLite with a keyword index (FTS5) and a vector index (sqlite-vec). Search fuses both.
 */
export function createKnowledge(opts: {
  db: Db;
  embedder: Embedder;
  /** Text of a file (runs in a worker thread in the app). */
  extract: (path: string) => Promise<string>;
  onChange: (botId: string) => void;
}) {
  const { db, embedder } = opts;
  const raw = db.sqlite;
  const watchers = new Map<string, FSWatcher>();
  const progress = new Map<string, { done: number; total: number }>();
  let queue: Promise<void> = Promise.resolve();

  const vecTable = (dim: number) => {
    if (!Number.isInteger(dim) || dim < 8 || dim > 8192) throw new Error(`Unexpected embedding size ${dim}`);
    const name = `knowledge_vec_${dim}`;
    raw.exec(`CREATE VIRTUAL TABLE IF NOT EXISTS ${name} USING vec0(bot_id text partition key, embedding float[${dim}])`);
    return name;
  };
  /** Our vec0 tables (sqlite-vec's own shadow tables share the prefix, hence the exact-name filter). */
  const vecTables = () =>
    (raw.prepare("SELECT name FROM sqlite_master WHERE type = 'table' AND name LIKE 'knowledge_vec_%'").all() as { name: string }[])
      .map((r) => r.name)
      .filter((n) => /^knowledge_vec_\d+$/.test(n));

  /** Removes chunks (and their keyword/vector rows) for the given files. */
  function dropChunks(fileIds: string[]) {
    if (!fileIds.length) return;
    const ids = db.select({ id: knowledgeChunks.id }).from(knowledgeChunks).where(inArray(knowledgeChunks.fileId, fileIds)).all().map((r) => r.id);
    const tx = raw.transaction(() => {
      for (const id of ids) {
        raw.prepare('DELETE FROM knowledge_fts WHERE rowid = ?').run(id);
        for (const t of vecTables()) raw.prepare(`DELETE FROM ${t} WHERE rowid = ?`).run(BigInt(id));
      }
      db.delete(knowledgeChunks).where(inArray(knowledgeChunks.fileId, fileIds)).run();
    });
    tx();
  }

  async function listFiles(dir: string, out: string[] = []): Promise<string[]> {
    for (const e of await readdir(dir, { withFileTypes: true })) {
      if (out.length >= MAX_FOLDER_FILES) break;
      if (e.name.startsWith('.') && e.name !== '.github') continue;
      const p = join(dir, e.name);
      if (e.isDirectory()) {
        if (!SKIP_DIRS.has(e.name)) await listFiles(p, out);
      } else if (INDEXABLE.test(e.name)) out.push(p);
    }
    return out;
  }

  async function embedRows(botId: string, rows: { id: number; text: string }[], model: string) {
    for (let i = 0; i < rows.length; i += EMBED_BATCH) {
      const batch = rows.slice(i, i + EMBED_BATCH);
      const vectors = await embedder.embed(model, batch.map((r) => r.text), 'document');
      const table = vecTable(vectors[0]!.length);
      const insert = raw.prepare(`INSERT INTO ${table}(rowid, bot_id, embedding) VALUES (?, ?, ?)`);
      raw.transaction(() => batch.forEach((r, j) => insert.run(BigInt(r.id), botId, new Float32Array(vectors[j]!))))();
    }
  }

  /** A copy from another device has no files here: only (re)build its vectors from the synced text. */
  async function embedSynced(source: typeof knowledgeSources.$inferSelect, model: string | null) {
    if (source.embedModel === model) return;
    const rows = raw
      .prepare('SELECT c.id, c.text FROM knowledge_chunks c JOIN knowledge_files f ON f.id = c.file_id WHERE f.source_id = ? ORDER BY c.id')
      .all(source.id) as { id: number; text: string }[];
    raw.transaction(() => rows.forEach((r) => vecTables().forEach((t) => raw.prepare(`DELETE FROM ${t} WHERE rowid = ?`).run(BigInt(r.id)))))();
    if (model) await embedRows(source.botId, rows, model);
  }

  async function indexFile(source: typeof knowledgeSources.$inferSelect, path: string, model: string | null) {
    const info = await stat(path);
    const existing = db.select().from(knowledgeFiles).where(and(eq(knowledgeFiles.sourceId, source.id), eq(knowledgeFiles.path, path))).get();
    if (existing && existing.mtimeMs === info.mtimeMs && existing.size === info.size && !existing.error && source.embedModel === model) return;
    if (existing) {
      dropChunks([existing.id]);
      db.delete(knowledgeFiles).where(eq(knowledgeFiles.id, existing.id)).run();
    }
    const file = db.insert(knowledgeFiles).values({ sourceId: source.id, path, mtimeMs: info.mtimeMs, size: info.size }).returning().get();
    try {
      if (info.size > MAX_FILE_BYTES) throw new Error('larger than 30 MB');
      const text = await opts.extract(path);
      const chunks = chunkText(text);
      const rows = raw.transaction(() =>
        chunks.map((c) => {
          const row = db.insert(knowledgeChunks).values({ fileId: file.id, botId: source.botId, location: c.location, text: c.text }).returning({ id: knowledgeChunks.id }).get();
          raw.prepare('INSERT INTO knowledge_fts(rowid, text, bot_id) VALUES (?, ?, ?)').run(row.id, c.text, source.botId);
          return { id: row.id, text: c.text };
        }),
      )();
      if (model) await embedRows(source.botId, rows, model);
    } catch (err) {
      db.update(knowledgeFiles).set({ error: err instanceof Error ? err.message : String(err) }).where(eq(knowledgeFiles.id, file.id)).run();
    }
  }

  /** (Re)indexes a source. Unchanged files are skipped; vanished files are removed. */
  function index(sourceId: string) {
    queue = queue.then(async () => {
      const source = db.select().from(knowledgeSources).where(eq(knowledgeSources.id, sourceId)).get();
      if (!source) return;
      const model = embedder.model();
      db.update(knowledgeSources).set({ status: 'indexing', error: null }).where(eq(knowledgeSources.id, sourceId)).run();
      opts.onChange(source.botId);
      try {
        if (source.synced) {
          await embedSynced(source, model);
          db.update(knowledgeSources).set({ status: 'ready', embedModel: model }).where(eq(knowledgeSources.id, sourceId)).run();
          return;
        }
        const paths = source.kind === 'folder' ? await listFiles(source.path) : [source.path];
        const known = db.select().from(knowledgeFiles).where(eq(knowledgeFiles.sourceId, sourceId)).all();
        const gone = known.filter((f) => !paths.includes(f.path)).map((f) => f.id);
        dropChunks(gone);
        if (gone.length) db.delete(knowledgeFiles).where(inArray(knowledgeFiles.id, gone)).run();
        progress.set(sourceId, { done: 0, total: paths.length });
        for (const [i, p] of paths.entries()) {
          await indexFile(source, p, model);
          progress.set(sourceId, { done: i + 1, total: paths.length });
          if (i % 5 === 4) opts.onChange(source.botId);
        }
        db.update(knowledgeSources).set({ status: 'ready', embedModel: model, updatedAt: new Date() }).where(eq(knowledgeSources.id, sourceId)).run();
      } catch (err) {
        db.update(knowledgeSources).set({ status: 'error', error: err instanceof Error ? err.message : String(err) }).where(eq(knowledgeSources.id, sourceId)).run();
      } finally {
        progress.delete(sourceId);
        opts.onChange(source.botId);
      }
    });
    return queue;
  }

  function startWatching(source: typeof knowledgeSources.$inferSelect) {
    if (source.kind !== 'folder' || !source.watched || watchers.has(source.id)) return;
    let timer: ReturnType<typeof setTimeout> | null = null;
    try {
      const w = watch(source.path, { recursive: true }, (_event, name) => {
        if (name && (!INDEXABLE.test(String(name)) || String(name).split(/[\\/]/).some((part) => SKIP_DIRS.has(part)))) return;
        if (timer) clearTimeout(timer);
        timer = setTimeout(() => void index(source.id), 1500); // debounce bursts of saves
      });
      w.on('error', () => stopWatching(source.id));
      watchers.set(source.id, w);
    } catch {
      /* folder missing or not watchable; indexing still works on demand */
    }
  }
  const stopWatching = (id: string) => {
    watchers.get(id)?.close();
    watchers.delete(id);
  };

  const service = {
    /** Starts watchers for watched folders and catches up on changes made while closed. */
    init() {
      // Owners deleted elsewhere (e.g. by sync from another device) leave their files behind: drop them.
      const orphans = raw.prepare('SELECT id FROM knowledge_sources WHERE bot_id NOT IN (SELECT id FROM personas) AND bot_id NOT IN (SELECT id FROM projects)').all() as { id: string }[];
      for (const o of orphans) service.remove(o.id);
      for (const s of db.select().from(knowledgeSources).all()) {
        startWatching(s);
        if (s.status !== 'ready' || s.watched) void index(s.id);
      }
    },

    async add(botId: string, path: string, kind: 'file' | 'folder', watched = false) {
      const existing = db.select().from(knowledgeSources).where(and(eq(knowledgeSources.botId, botId), eq(knowledgeSources.path, path))).get();
      if (existing) return existing.id;
      const s = db.insert(knowledgeSources).values({ botId, path, kind, name: basename(path), watched: kind === 'folder' && watched }).returning().get();
      startWatching(s);
      void index(s.id);
      opts.onChange(botId);
      return s.id;
    },

    reindex: (sourceId: string) => index(sourceId),

    /**
     * A knowledge source synced from another device: stored as a read-only copy (text only) and
     * embedded here. Sources that live on this device are never overwritten by their echo.
     */
    applyRemote(id: string, data: KnowledgeRecord | null) {
      const local = db.select().from(knowledgeSources).where(eq(knowledgeSources.id, id)).get();
      if (local && !local.synced) return;
      if (local) service.remove(id);
      if (!data) return;
      const r = data.row;
      raw.transaction(() => {
        db.insert(knowledgeSources)
          .values({ id, botId: String(r['bot_id']), kind: r['kind'] === 'folder' ? 'folder' : 'file', path: String(r['path']), name: String(r['name']), watched: false, status: 'queued', synced: true })
          .run();
        for (const f of data.files) {
          db.insert(knowledgeFiles).values({ id: String(f['id']), sourceId: id, path: String(f['path']), mtimeMs: Number(f['mtime_ms']), size: Number(f['size']), error: (f['error'] as string | null) ?? null }).run();
        }
        const fileIds = new Set(data.files.map((f) => String(f['id'])));
        for (const c of data.chunks) {
          if (!fileIds.has(c.file_id)) continue;
          const row = db.insert(knowledgeChunks).values({ fileId: c.file_id, botId: String(r['bot_id']), location: c.location, text: c.text }).returning({ id: knowledgeChunks.id }).get();
          raw.prepare('INSERT INTO knowledge_fts(rowid, text, bot_id) VALUES (?, ?, ?)').run(row.id, c.text, String(r['bot_id']));
        }
      })();
      void index(id);
      opts.onChange(String(r['bot_id']));
    },

    remove(sourceId: string) {
      const s = db.select().from(knowledgeSources).where(eq(knowledgeSources.id, sourceId)).get();
      if (!s) return;
      stopWatching(sourceId);
      dropChunks(db.select({ id: knowledgeFiles.id }).from(knowledgeFiles).where(eq(knowledgeFiles.sourceId, sourceId)).all().map((f) => f.id));
      db.delete(knowledgeSources).where(eq(knowledgeSources.id, sourceId)).run();
      opts.onChange(s.botId);
    },

    removeBot(botId: string) {
      for (const s of db.select({ id: knowledgeSources.id }).from(knowledgeSources).where(eq(knowledgeSources.botId, botId)).all()) service.remove(s.id);
    },

    list(botId: string): KnowledgeSourceSummary[] {
      const model = embedder.model();
      return db
        .select()
        .from(knowledgeSources)
        .where(eq(knowledgeSources.botId, botId))
        .all()
        .map((s) => {
          const files = db.select().from(knowledgeFiles).where(eq(knowledgeFiles.sourceId, s.id)).all();
          const chunks = files.length
            ? (raw.prepare(`SELECT COUNT(*) AS n FROM knowledge_chunks WHERE file_id IN (${files.map(() => '?').join(',')})`).get(...files.map((f) => f.id)) as { n: number }).n
            : 0;
          return {
            id: s.id,
            kind: s.kind,
            name: s.name,
            path: s.path,
            watched: s.watched,
            status: s.status,
            error: s.error,
            files: files.length,
            failedFiles: files.filter((f) => f.error).map((f) => ({ path: relative(s.kind === 'folder' ? s.path : '', f.path) || f.path, error: f.error! })),
            chunks,
            semantic: !!s.embedModel,
            stale: s.status === 'ready' && (s.embedModel ?? null) !== model,
            progress: progress.get(s.id) ?? null,
            synced: s.synced,
          };
        });
    },

    hasKnowledge: (botId: string) => !!db.select({ id: knowledgeChunks.id }).from(knowledgeChunks).where(eq(knowledgeChunks.botId, botId)).limit(1).get(),

    /** Hybrid search: FTS5 keyword ranking + sqlite-vec nearest neighbours, fused by rank. */
    /** Hybrid search over one owner's files, or several (a bot and its chat's project): all ranked lists fuse together. */
    async search(owners: string | string[], query: string, k = 6, opts: { semantic?: boolean } = {}): Promise<KnowledgeHit[]> {
      const lists: number[][] = [];
      const q = ftsQuery(query);
      const model = embedder.model();
      let vector: number[] | null | undefined;
      for (const botId of [owners].flat()) {
        if (q) {
          lists.push(
            (raw.prepare('SELECT rowid AS id FROM knowledge_fts WHERE knowledge_fts MATCH ? AND bot_id = ? ORDER BY bm25(knowledge_fts) LIMIT 24').all(q, botId) as { id: number }[]).map((r) => r.id),
          );
        }
        if (model && opts.semantic !== false && db.select({ id: knowledgeSources.id }).from(knowledgeSources).where(and(eq(knowledgeSources.botId, botId), eq(knowledgeSources.embedModel, model))).get()) {
          try {
            if (vector === undefined) vector = (await embedder.embed(model, [query], 'query'))[0] ?? null;
            if (!vector) continue;
            lists.push(
              (raw.prepare(`SELECT rowid AS id FROM ${vecTable(vector.length)} WHERE embedding MATCH ? AND k = 24 AND bot_id = ?`).all(new Float32Array(vector), botId) as { id: number | bigint }[]).map((r) => Number(r.id)),
            );
          } catch {
            vector = null; // embedding model unavailable right now: keyword results still work
          }
        }
      }
      const ranked = reciprocalRankFusion(lists).slice(0, k);
      if (!ranked.length) return [];
      const rows = db
        .select({ id: knowledgeChunks.id, text: knowledgeChunks.text, location: knowledgeChunks.location, path: knowledgeFiles.path })
        .from(knowledgeChunks)
        .innerJoin(knowledgeFiles, eq(knowledgeChunks.fileId, knowledgeFiles.id))
        .where(inArray(knowledgeChunks.id, ranked.map((r) => r.id)))
        .all();
      const byId = new Map(rows.map((r) => [r.id, r]));
      return ranked.flatMap((r) => {
        const row = byId.get(r.id);
        return row ? [{ chunkId: row.id, text: row.text, location: row.location, path: row.path, name: basename(row.path), score: r.score }] : [];
      });
    },

    /** Only files that are part of some bot's knowledge may be opened from a citation. */
    isKnownFile: (path: string) => !!db.select({ id: knowledgeFiles.id }).from(knowledgeFiles).where(eq(knowledgeFiles.path, path)).get(),

    /** Resolves when everything queued so far has been indexed (tests). */
    idle: () => queue,

    dispose() {
      for (const id of [...watchers.keys()]) stopWatching(id);
    },
  };
  return service;
}

export type Knowledge = ReturnType<typeof createKnowledge>;

/** Context block injected into the system prompt, plus matching citation parts. */
export function knowledgeContext(hits: KnowledgeHit[]) {
  if (!hits.length) return null;
  const text = [
    'Relevant excerpts from the files attached to this bot are below. Use them when they help, cite them inline as [1], [2]… matching the numbers, and say so if they don’t contain the answer.',
    ...hits.map((h, i) => `[${i + 1}] ${h.name}${h.location ? `, ${h.location}` : ''}\n${h.text}`),
  ].join('\n\n');
  const citations = hits.map((h) => ({
    url: `file:///${h.path.replace(/\\/g, '/').replace(/^\/+/, '')}${h.location?.startsWith('page ') ? `#page=${h.location.slice(5)}` : ''}`,
    title: `${h.name}${h.location ? ` · ${h.location}` : ''}`,
  }));
  return { text, citations };
}
