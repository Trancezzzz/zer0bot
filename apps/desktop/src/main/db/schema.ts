import { sql } from 'drizzle-orm';
import { blob, index, integer, real, sqliteTable, text, type AnySQLiteColumn } from 'drizzle-orm/sqlite-core';

const id = () => text('id').primaryKey().$defaultFn(() => crypto.randomUUID());
const createdAt = () =>
  integer('created_at', { mode: 'timestamp_ms' }).notNull().default(sql`(unixepoch() * 1000)`);
const updatedAt = () =>
  integer('updated_at', { mode: 'timestamp_ms' }).notNull().default(sql`(unixepoch() * 1000)`);

export const projects = sqliteTable('projects', {
  id: id(),
  name: text('name').notNull(),
  instructions: text('instructions'),
  defaultModel: text('default_model'),
  createdAt: createdAt(),
  updatedAt: updatedAt(),
});

export const personas = sqliteTable('personas', {
  id: id(),
  name: text('name').notNull(),
  avatar: text('avatar'),
  systemPrompt: text('system_prompt').notNull(),
  defaultModel: text('default_model'),
  params: text('params', { mode: 'json' }).$type<Record<string, unknown>>(),
  enabledTools: text('enabled_tools', { mode: 'json' }).$type<string[]>(),
  builtin: integer('builtin', { mode: 'boolean' }).notNull().default(false),
  /** Hex colour for the bot's avatar. */
  color: text('color').notNull().default('#00E5FF'),
  /** Pinned bots show as large tiles at the top of the sidebar. */
  pinned: integer('pinned', { mode: 'boolean' }).notNull().default(false),
  sort: integer('sort').notNull().default(0),
  createdAt: createdAt(),
  updatedAt: updatedAt(),
});

export const conversations = sqliteTable(
  'conversations',
  {
    id: id(),
    title: text('title').notNull().default('New chat'),
    projectId: text('project_id').references(() => projects.id, { onDelete: 'set null' }),
    personaId: text('persona_id').references(() => personas.id, { onDelete: 'set null' }),
    systemPrompt: text('system_prompt'),
    /** The leaf message of the branch currently shown. */
    activeLeafId: text('active_leaf_id'),
    pinned: integer('pinned', { mode: 'boolean' }).notNull().default(false),
    archived: integer('archived', { mode: 'boolean' }).notNull().default(false),
    localOnly: integer('local_only', { mode: 'boolean' }).notNull().default(false),
    /** Private chat: never listed, synced or used for memory; deleted when the app starts or quits. */
    isPrivate: integer('private', { mode: 'boolean' }).notNull().default(false),
    /** Per-chat overrides (ChatSettings); instructions live in system_prompt. */
    settings: text('settings', { mode: 'json' }).$type<Record<string, unknown>>(),
    createdAt: createdAt(),
    updatedAt: updatedAt(),
  },
  (t) => [index('conversations_updated_idx').on(t.updatedAt)],
);

export const messages = sqliteTable(
  'messages',
  {
    id: id(),
    conversationId: text('conversation_id')
      .notNull()
      .references(() => conversations.id, { onDelete: 'cascade' }),
    /** Null for the first message. Siblings sharing a parent are branches. */
    parentId: text('parent_id').references((): AnySQLiteColumn => messages.id, { onDelete: 'cascade' }),
    role: text('role', { enum: ['system', 'user', 'assistant', 'tool'] }).notNull(),
    /** Unified content parts (text, images, tool calls, reasoning, citations) as JSON. */
    content: text('content', { mode: 'json' }).$type<unknown[]>().notNull(),
    providerId: text('provider_id'),
    modelId: text('model_id'),
    finishReason: text('finish_reason'),
    feedback: integer('feedback'),
    feedbackNote: text('feedback_note'),
    createdAt: createdAt(),
  },
  (t) => [index('messages_conversation_idx').on(t.conversationId), index('messages_parent_idx').on(t.parentId)],
);

export const attachments = sqliteTable('attachments', {
  id: id(),
  messageId: text('message_id').references(() => messages.id, { onDelete: 'cascade' }),
  projectId: text('project_id').references(() => projects.id, { onDelete: 'cascade' }),
  name: text('name').notNull(),
  mimeType: text('mime_type').notNull(),
  size: integer('size').notNull(),
  /** Path relative to the app-data attachments folder. */
  path: text('path').notNull(),
  createdAt: createdAt(),
});

export const providers = sqliteTable('providers', {
  /** e.g. "openai", or a generated id for custom endpoints. */
  id: text('id').primaryKey(),
  kind: text('kind').notNull(),
  displayName: text('display_name').notNull(),
  baseUrl: text('base_url'),
  /** Non-secret custom headers only. Secret headers go in credentials. */
  headers: text('headers', { mode: 'json' }).$type<Record<string, string>>(),
  /** Manual model list (Azure deployments, services without a /models endpoint). */
  modelIds: text('model_ids', { mode: 'json' }).$type<string[]>(),
  enabled: integer('enabled', { mode: 'boolean' }).notNull().default(true),
  createdAt: createdAt(),
});

export const credentials = sqliteTable('credentials', {
  providerId: text('provider_id').primaryKey(),
  kind: text('kind', { enum: ['api_key', 'oauth'] }).notNull().default('api_key'),
  /** safeStorage ciphertext. Never plaintext. */
  ciphertext: blob('ciphertext', { mode: 'buffer' }).notNull(),
  masked: text('masked').notNull(),
  updatedAt: updatedAt(),
});

export const prompts = sqliteTable('prompts', {
  id: id(),
  name: text('name').notNull(),
  body: text('body').notNull(),
  tags: text('tags', { mode: 'json' }).$type<string[]>(),
  favorite: integer('favorite', { mode: 'boolean' }).notNull().default(false),
  createdAt: createdAt(),
  updatedAt: updatedAt(),
});

export const memories = sqliteTable('memories', {
  id: id(),
  content: text('content').notNull(),
  createdAt: createdAt(),
  updatedAt: updatedAt(),
});

export const usage = sqliteTable(
  'usage',
  {
    id: id(),
    messageId: text('message_id').references(() => messages.id, { onDelete: 'set null' }),
    conversationId: text('conversation_id').references(() => conversations.id, { onDelete: 'set null' }),
    providerId: text('provider_id').notNull(),
    modelId: text('model_id').notNull(),
    inputTokens: integer('input_tokens').notNull().default(0),
    outputTokens: integer('output_tokens').notNull().default(0),
    costUsd: real('cost_usd'),
    latencyMs: integer('latency_ms'),
    createdAt: createdAt(),
  },
  (t) => [index('usage_created_idx').on(t.createdAt)],
);

/** Small key/value store for app preferences (default model, theme, ...). */
export const settings = sqliteTable('settings', {
  key: text('key').primaryKey(),
  value: text('value', { mode: 'json' }).$type<unknown>(),
});

/** A file or folder attached to a bot as knowledge. */
export const knowledgeSources = sqliteTable('knowledge_sources', {
  id: id(),
  /** Owner: a bot (persona) id or a project id. No FK since it can be either; orphans are swept at startup. */
  botId: text('bot_id').notNull(),
  kind: text('kind', { enum: ['file', 'folder'] }).notNull(),
  path: text('path').notNull(),
  name: text('name').notNull(),
  /** Folders: re-index automatically when files change. */
  watched: integer('watched', { mode: 'boolean' }).notNull().default(false),
  status: text('status', { enum: ['queued', 'indexing', 'ready', 'error'] }).notNull().default('queued'),
  error: text('error'),
  /** Embedding model used for this source's vectors ("providerId/modelId"), or null = keyword only. */
  embedModel: text('embed_model'),
  /** A read-only copy from another device (its files aren't here): never re-read from disk or synced back. */
  synced: integer('synced', { mode: 'boolean' }).notNull().default(false),
  createdAt: createdAt(),
  updatedAt: updatedAt(),
});

export const knowledgeFiles = sqliteTable(
  'knowledge_files',
  {
    id: id(),
    sourceId: text('source_id')
      .notNull()
      .references(() => knowledgeSources.id, { onDelete: 'cascade' }),
    path: text('path').notNull(),
    mtimeMs: real('mtime_ms').notNull(),
    size: integer('size').notNull(),
    error: text('error'),
  },
  (t) => [index('knowledge_files_source_idx').on(t.sourceId)],
);

/** Chunks; rowid doubles as the key in the FTS5 and sqlite-vec virtual tables. */
export const knowledgeChunks = sqliteTable(
  'knowledge_chunks',
  {
    id: integer('id').primaryKey({ autoIncrement: true }),
    fileId: text('file_id')
      .notNull()
      .references(() => knowledgeFiles.id, { onDelete: 'cascade' }),
    botId: text('bot_id').notNull(),
    location: text('location'),
    text: text('text').notNull(),
  },
  (t) => [index('knowledge_chunks_file_idx').on(t.fileId), index('knowledge_chunks_bot_idx').on(t.botId)],
);

/** Canvas documents (long outputs edited beside a chat) and their version history. */
export const canvasDocs = sqliteTable('canvas_docs', {
  id: id(),
  conversationId: text('conversation_id')
    .notNull()
    .references(() => conversations.id, { onDelete: 'cascade' }),
  title: text('title').notNull(),
  lang: text('lang').notNull().default('markdown'),
  createdAt: createdAt(),
  updatedAt: updatedAt(),
});

export const canvasVersions = sqliteTable(
  'canvas_versions',
  {
    id: id(),
    docId: text('doc_id')
      .notNull()
      .references(() => canvasDocs.id, { onDelete: 'cascade' }),
    content: text('content').notNull(),
    /** What changed ("Edited by you", "zer0bot: shorter intro", …). */
    note: text('note'),
    createdAt: createdAt(),
  },
  (t) => [index('canvas_versions_doc_idx').on(t.docId)],
);

/**
 * Sync change log, filled by triggers (see drizzle/0005): one row per insert/update/delete of a
 * synced entity. Messages log their conversation, which syncs as one unit with its messages.
 */
export const syncChanges = sqliteTable('sync_changes', {
  seq: integer('seq').primaryKey({ autoIncrement: true }),
  kind: text('kind', { enum: ['bot', 'conversation', 'project', 'prompt', 'memory'] }).notNull(),
  entityId: text('entity_id').notNull(),
  deleted: integer('deleted', { mode: 'boolean' }).notNull().default(false),
  changedAt: integer('changed_at', { mode: 'timestamp_ms' }).notNull().$defaultFn(() => new Date()),
});

/** Single row. While applying pulled changes, `applying` = 1 so the triggers don't log them again. */
export const syncFlags = sqliteTable('sync_flags', {
  id: integer('id').primaryKey(),
  applying: integer('applying', { mode: 'boolean' }).notNull().default(false),
});
