import Database from 'better-sqlite3';
import { drizzle } from 'drizzle-orm/better-sqlite3';
import { migrate } from 'drizzle-orm/better-sqlite3/migrator';
import * as sqliteVec from 'sqlite-vec';
import * as schema from './schema';

export type Db = ReturnType<typeof openDatabase>;

/** Opens (or creates) the database at `file` and applies pending migrations. Use ':memory:' in tests. */
export function openDatabase(file: string, migrationsFolder: string) {
  const sqlite = new Database(file);
  sqlite.pragma('journal_mode = WAL');
  // Packaged: the extension sits in app.asar.unpacked (native files can't load from inside asar).
  sqlite.loadExtension(sqliteVec.getLoadablePath().replace(/app\.asar([\\/])/, 'app.asar.unpacked$1'));
  const db = drizzle(sqlite, { schema });
  // FKs off while migrating: table rebuilds drop the old table, which would otherwise cascade-delete
  // child rows (the PRAGMA inside a migration file is a no-op in drizzle's transaction).
  sqlite.pragma('foreign_keys = OFF');
  migrate(db, { migrationsFolder });
  sqlite.pragma('foreign_keys = ON');
  // Keyword index for knowledge (rowid = knowledge_chunks.id). Vector tables are created per
  // embedding size on first use (see knowledge.ts).
  sqlite.exec("CREATE VIRTUAL TABLE IF NOT EXISTS knowledge_fts USING fts5(text, bot_id UNINDEXED, tokenize='unicode61 remove_diacritics 2')");
  return Object.assign(db, { sqlite });
}

export { schema };
