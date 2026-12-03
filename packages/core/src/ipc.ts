import { z } from 'zod';
import { appearanceSchema, attachmentInputSchema, botInputSchema, chatSettingsSchema, mcpServerInputSchema, modelRefSchema, promptInputSchema } from './schemas';
import type { AccountStatus, ChatHit, ScheduledTask, UpdateState, UserLocation, ProjectSummary, SandboxActivity, SandboxFile, Appearance, MemoryItem, UsageSummary, CanvasDoc, CanvasVersion, McpServerConfig, McpServerStatus, BotSummary, ConversationSummary, DesktopSettings, EmbeddingChoice, KnowledgeSourceSummary, ModelGroup, SavedPrompt, StoredMessage } from './bots';
import { unifiedChatRequestSchema, type ModelInfo, type UnifiedChunk } from './chat';
import type { CatalogEntry, Fit, Hardware, InstalledModel, LocalStatus } from './local';

const providerId = z.string().min(1).max(64);
const id = z.string().min(1).max(64);
/** Outputs are produced by trusted main-process code, so they are typed but not validated. */
const out = <T>() => z.custom<T>();

/**
 * The single source of truth for main <-> renderer IPC.
 * Main validates every input with these schemas; the renderer gets types for free.
 */
export const ipcContract = {
  'app:info': {
    input: z.void(),
    output: z.object({ name: z.string(), version: z.string(), platform: z.string() }),
  },
  'secrets:set': {
    input: z.object({ providerId, secret: z.string().min(1).max(8192) }),
    output: z.object({ masked: z.string() }),
  },
  'secrets:status': { input: z.object({ providerId }), output: z.object({ masked: z.string().nullable() }) },
  'secrets:delete': { input: z.object({ providerId }), output: z.void() },

  'providers:list': { input: z.void(), output: out<ProviderSummary[]>() },
  'providers:configure': {
    input: z.object({
      providerId,
      baseUrl: z.url().max(2048).nullable().optional(),
      headers: z.record(z.string().max(256), z.string().max(4096)).optional(),
      enabled: z.boolean().optional(),
      /** Manual model list; empty array clears it. */
      modelIds: z.array(z.string().trim().min(1).max(200)).max(200).optional(),
    }),
    output: z.void(),
  },
  'providers:addCustom': {
    input: z.object({ displayName: z.string().min(1).max(64), baseUrl: z.url().max(2048), local: z.boolean().optional() }),
    output: z.object({ id: z.string() }),
  },
  'providers:remove': { input: z.object({ providerId }), output: z.void() },
  'providers:models': { input: z.object({ providerId }), output: out<ModelInfo[]>() },
  'providers:test': {
    input: z.object({ providerId }),
    output: z.object({ ok: z.boolean(), models: z.number(), error: z.string().optional() }),
  },
  'providers:openKeyPage': { input: z.object({ providerId }), output: z.void() },
  /** Official OAuth sign-in (system browser + loopback callback); stores the resulting key. */
  'providers:oauth': { input: z.object({ providerId }), output: z.object({ masked: z.string() }) },

  'chat:stream': {
    input: z.object({ streamId: z.uuid(), providerId, request: unifiedChatRequestSchema }),
    output: z.void(),
  },
  /** `streamId` may also be a conversation id. */
  'chat:stop': { input: z.object({ streamId: z.string().max(64) }), output: z.void() },

  /** Compare mode: one prompt → 2–4 models answering side by side (as sibling replies). */
  'chat:compare': {
    input: z.object({
      conversationId: id,
      text: z.string().min(1).max(200_000).optional(),
      models: z.array(modelRefSchema).min(2).max(4),
      reasoning: z.boolean().optional(),
      attachments: z.array(attachmentInputSchema).max(10).optional(),
    }),
    output: z.object({ userMessageId: z.string(), replies: z.array(z.object({ assistantMessageId: z.string(), model: z.string(), streamId: z.string() })) }),
  },
  'compare:pick': { input: z.object({ winner: modelRefSchema, contenders: z.array(modelRefSchema).max(4) }), output: z.void() },
  'compare:leaderboard': { input: z.void(), output: out<Record<string, { wins: number; rounds: number }>>() },

  'tools:config': { input: z.void(), output: out<ToolsConfig>() },
  /** Optional zer0bot account and end-to-end encrypted sync. */
  'account:status': { input: z.void(), output: out<AccountStatus>() },
  'account:signInEmail': { input: z.object({ email: z.string().trim().email().max(254) }), output: z.void() },
  'account:signInProvider': { input: z.object({ provider: z.enum(['google', 'github']) }), output: z.void() },
  'account:signOut': { input: z.void(), output: z.void() },
  /** Creates (first device) or checks (other devices) the sync passphrase. Never stored or sent. */
  'account:setPassphrase': { input: z.object({ passphrase: z.string().min(8).max(256) }), output: z.void() },
  'account:hasRemoteKey': { input: z.void(), output: z.boolean() },
  'account:syncNow': { input: z.void(), output: z.void() },
  /** zer0bot's own search engine (SearXNG on this computer). */
  'search:status': { input: z.void(), output: out<{ state: 'absent' | 'installing' | 'starting' | 'ready' | 'error' | 'unavailable'; message: string | null }>() },
  /** Reinstalls the search engine from scratch. */
  'search:repair': { input: z.void(), output: z.void() },
  'tools:setSearch': {
    input: z.object({ kind: z.enum(['local', 'free', 'tavily', 'brave', 'searxng']).nullable(), apiKey: z.string().max(512).optional(), baseUrl: z.url().max(2048).optional() }),
    output: z.void(),
  },
  'tools:addFolder': { input: z.void(), output: z.object({ added: z.string().nullable() }) },
  'tools:removeFolder': { input: z.object({ path: z.string().max(4096) }), output: z.void() },
  'tools:setTrusted': { input: z.object({ name: z.string().max(64), trusted: z.boolean() }), output: z.void() },
  'tools:setStepLimit': { input: z.object({ limit: z.number().int().min(1).max(50) }), output: z.void() },
  /** Answer to a tool approval prompt. */
  'memory:list': { input: z.void(), output: out<MemoryItem[]>() },
  'memory:add': { input: z.object({ content: z.string().trim().min(1).max(500) }), output: z.object({ id: z.string() }) },
  'memory:update': { input: z.object({ id, content: z.string().trim().min(1).max(500) }), output: z.void() },
  'memory:delete': { input: z.object({ id }), output: z.void() },
  /** "Forget everything". */
  'memory:clear': { input: z.void(), output: z.void() },
  'usage:summary': { input: z.void(), output: out<UsageSummary>() },
  'usage:setBudget': { input: z.object({ budget: z.number().positive().max(100_000).nullable() }), output: z.void() },
  'canvas:list': { input: z.object({ conversationId: id }), output: out<CanvasDoc[]>() },
  'canvas:create': {
    input: z.object({ conversationId: id, title: z.string().trim().min(1).max(120), lang: z.string().max(32), content: z.string().max(2_000_000) }),
    output: out<CanvasDoc>(),
  },
  'canvas:save': {
    input: z.object({ docId: id, content: z.string().max(2_000_000), note: z.string().max(200).nullable(), title: z.string().trim().min(1).max(120).optional() }),
    output: out<CanvasDoc>(),
  },
  'canvas:versions': { input: z.object({ docId: id }), output: out<CanvasVersion[]>() },
  'canvas:delete': { input: z.object({ docId: id }), output: z.void() },
  /** Registers HTML for the sandboxed live preview and returns its zpreview: URL. */
  'canvas:preview': { input: z.object({ html: z.string().max(2_000_000) }), output: z.object({ url: z.string() }) },
  'mcp:list': { input: z.void(), output: out<{ config: McpServerConfig; status: McpServerStatus; hasSecrets: boolean }[]>() },
  'mcp:save': { input: mcpServerInputSchema, output: z.object({ id: z.string() }) },
  'mcp:remove': { input: z.object({ id }), output: z.void() },
  'mcp:reconnect': { input: z.object({ id }), output: z.void() },
  'tool:respond': { input: z.object({ requestId: z.string().max(64), decision: z.enum(['allow', 'always', 'deny']) }), output: z.void() },

  'knowledge:list': { input: z.object({ botId: id }), output: out<KnowledgeSourceSummary[]>() },
  'knowledge:addFiles': { input: z.object({ botId: id }), output: z.object({ added: z.number() }) },
  'knowledge:addFolder': { input: z.object({ botId: id, watched: z.boolean() }), output: z.object({ added: z.number() }) },
  'knowledge:remove': { input: z.object({ sourceId: id }), output: z.void() },
  'knowledge:reindex': { input: z.object({ sourceId: id }), output: z.void() },
  /** Opens (or reveals) a file cited from knowledge; only indexed files are allowed. */
  'knowledge:open': { input: z.object({ url: z.string().max(4200), reveal: z.boolean().optional() }), output: z.void() },
  'knowledge:embedding': { input: z.void(), output: out<EmbeddingChoice>() },
  'knowledge:setEmbedding': { input: z.object({ ref: modelRefSchema.nullable() }), output: z.void() },

  'prompts:list': { input: z.void(), output: out<SavedPrompt[]>() },
  'prompts:create': { input: promptInputSchema, output: z.object({ id: z.string() }) },
  'prompts:update': { input: promptInputSchema.partial().extend({ id }), output: z.void() },
  'prompts:delete': { input: z.object({ id }), output: z.void() },

  'bots:list': { input: z.void(), output: out<BotSummary[]>() },
  'bots:create': { input: botInputSchema, output: z.object({ id: z.string() }) },
  'bots:update': { input: botInputSchema.partial().extend({ id }), output: z.void() },
  'bots:delete': { input: z.object({ id }), output: z.void() },
  /** Saves a bot as a shareable .zer0bot-bot.json file (no chats, no keys). */
  'bots:export': { input: z.object({ id }), output: z.object({ saved: z.boolean() }) },
  /** Picks a bot file, validates it and adds the bot. */
  'bots:import': { input: z.void(), output: z.object({ id: z.string() }).nullable() },
  /** Save dialog for a chat: .zer0bot archive (all branches + images), JSON, or the given Markdown. */
  'data:exportChat': { input: z.object({ conversationId: id, markdown: z.string().max(20_000_000) }), output: z.object({ saved: z.boolean() }) },
  /** Imports .zer0bot / zer0bot JSON / ChatGPT or Claude conversations.json into a bot. */
  'data:importChats': { input: z.object({ botId: id }), output: z.object({ conversationIds: z.array(z.string()) }).nullable() },
  /** Full backup. Keys are only included when a password encrypts the file. */
  'data:backup': { input: z.object({ password: z.string().min(8).max(256).optional() }), output: z.object({ saved: z.boolean() }) },
  /** Stages a backup and restarts the app to apply it. */
  'data:restore': { input: z.object({ password: z.string().max(256).optional() }), output: z.object({ restarting: z.boolean() }) },
  /** Opens the bot's latest conversation, creating one if needed. */
  'bots:open': { input: z.object({ id, fresh: z.boolean().optional(), private: z.boolean().optional() }), output: z.object({ conversationId: z.string() }) },

  'conversations:messages': { input: z.object({ conversationId: id }), output: out<StoredMessage[]>() },
  /** Thumbs up/down on a reply (null clears it), with an optional note. */
  'messages:feedback': { input: z.object({ messageId: id, rating: z.union([z.literal(1), z.literal(-1)]).nullable(), note: z.string().trim().max(1000).nullable().optional() }), output: z.void() },
  'conversations:clear': { input: z.object({ conversationId: id }), output: z.void() },
  'conversations:messagesById': { input: z.object({ conversationId: id, ids: z.array(id).max(8) }), output: out<StoredMessage[]>() },
  'conversations:get': { input: z.object({ conversationId: id }), output: out<ConversationSummary | null>() },
  /** A bot's chats; archived: true lists only its archived ones. */
  /** No botId: recent chats across all bots (the sidebar's history). */
  'conversations:list': { input: z.object({ botId: id.optional(), archived: z.boolean().optional() }), output: out<ConversationSummary[]>() },
  'conversations:archive': { input: z.object({ conversationId: id, archived: z.boolean() }), output: z.void() },
  /** Files a chat under a project (null = no project). */
  /** Per-chat instructions and overrides (model, sampling, context, toggles). */
  'conversations:setSettings': { input: z.object({ conversationId: id, instructions: z.string().max(20_000).nullable().optional(), settings: chatSettingsSchema.optional() }), output: z.void() },
  'conversations:setProject': { input: z.object({ conversationId: id, projectId: id.nullable() }), output: z.void() },
  /** Chats across all bots by title or message text; an empty query returns the most recent. */
  'conversations:search': { input: z.object({ query: z.string().max(200), limit: z.number().int().min(1).max(50).optional() }), output: out<ChatHit[]>() },
  'projects:list': { input: z.void(), output: out<ProjectSummary[]>() },
  'location:get': { input: z.void(), output: out<UserLocation | null>() },
  /** Looks a place up (Open-Meteo geocoding) and saves it. */
  'location:find': { input: z.object({ query: z.string().trim().min(1).max(120) }), output: out<UserLocation>() },
  /** Approximate location from this computer's public IP (ipapi.co), only when the user asks. */
  'location:detect': { input: z.void(), output: out<UserLocation>() },
  'location:clear': { input: z.void(), output: z.void() },
  'location:setUnits': { input: z.object({ units: z.enum(['metric', 'imperial']) }), output: z.void() },
  'tasks:list': { input: z.void(), output: out<ScheduledTask[]>() },
  'tasks:save': {
    input: z.object({
      id: id.optional(),
      name: z.string().trim().min(1).max(80),
      prompt: z.string().trim().min(1).max(20_000),
      botId: id,
      every: z.enum(['hour', 'day', 'weekday', 'week']),
      time: z.string().regex(/^([01]\d|2[0-3]):[0-5]\d$/),
      day: z.number().int().min(0).max(6).nullable(),
      enabled: z.boolean(),
      research: z.boolean(),
    }),
    output: z.object({ id: z.string() }),
  },
  'tasks:delete': { input: z.object({ id }), output: z.void() },
  /** Runs a task right away; returns the chat it ran in. */
  'tasks:runNow': { input: z.object({ id }), output: z.object({ conversationId: z.string() }) },
  'projects:save': {
    input: z.object({ id: id.optional(), name: z.string().trim().min(1).max(60), instructions: z.string().max(20_000), defaultModel: modelRefSchema.nullable() }),
    output: z.object({ id: z.string() }),
  },
  /** Deletes the project; its chats stay, unfiled. */
  'projects:delete': { input: z.object({ id }), output: z.void() },
  'projects:conversations': { input: z.object({ projectId: id }), output: out<ChatHit[]>() },
  'conversations:rename': { input: z.object({ conversationId: id, title: z.string().trim().min(1).max(120) }), output: z.void() },
  'conversations:pin': { input: z.object({ conversationId: id, pinned: z.boolean() }), output: z.void() },
  'conversations:delete': { input: z.object({ conversationId: id }), output: z.void() },
  /** Shows the branch containing messageId (following its newest descendants). */
  'conversations:switchBranch': { input: z.object({ conversationId: id, messageId: id }), output: z.void() },

  'files:saveText': {
    input: z.object({ defaultName: z.string().max(200), content: z.string().max(20_000_000) }),
    output: z.object({ saved: z.boolean() }),
  },
  'local:detect': { input: z.void(), output: z.object({ running: z.array(z.string()) }) },
  /** Extracts text from an attached document (PDF, DOCX, or text). */
  'files:extract': {
    input: z.object({ name: z.string().max(255), mimeType: z.string().max(128), data: z.string().max(45_000_000) }),
    output: z.object({ text: z.string(), truncated: z.boolean() }),
  },
  'desktop:get': { input: z.void(), output: out<DesktopSettings>() },
  'appearance:get': { input: z.void(), output: out<Appearance>() },
  /** Partial update; applied to every window (theme, zoom, fonts). */
  'appearance:set': { input: appearanceSchema.partial(), output: out<Appearance>() },

  // Built-in local engine
  'engine:hardware': { input: z.void(), output: out<Hardware>() },
  'engine:catalog': { input: z.void(), output: out<(CatalogEntry & { fit: Fit; installed: boolean })[]>() },
  'engine:installed': { input: z.void(), output: out<InstalledModel[]>() },
  'engine:status': { input: z.void(), output: out<LocalStatus>() },
  'engine:download': {
    input: z.union([
      z.object({ catalogId: z.string().max(64) }),
      // Hugging Face "owner/repo" and a .gguf path inside it; no "..", no absolute paths.
      z.object({
        repo: z.string().regex(/^[\w.-]+\/[\w.-]+$/).max(200),
        file: z.string().regex(/^(?!.*\.\.)[\w.-]+(\/[\w.-]+)*\.gguf$/i).max(300),
      }),
    ]),
    output: z.object({ id: z.string() }),
  },
  'engine:pause': { input: z.object({ id }), output: z.void() },
  'engine:resume': { input: z.object({ id }), output: z.void() },
  'engine:cancel': { input: z.object({ id }), output: z.void() },
  'engine:delete': { input: z.object({ modelId: id }), output: z.void() },
  'engine:import': { input: z.void(), output: out<InstalledModel | null>() },
  'engine:load': { input: z.object({ modelId: id }), output: z.void() },
  'engine:unload': { input: z.void(), output: z.void() },
  'ollama:pull': { input: z.object({ model: z.string().regex(/^[\w.:/-]+$/).max(200) }), output: z.void() },
  'ollama:delete': { input: z.object({ model: z.string().max(200) }), output: z.void() },
  /** Validates and registers a global shortcut; returns false if the OS refused it. */
  'desktop:setHotkey': { input: z.object({ accelerator: z.string().min(1).max(64) }), output: z.object({ ok: z.boolean() }) },
  'app:openDataFolder': { input: z.void(), output: z.void() },
  /** Bug-report summary: versions, OS, providers, recent warnings. Keys and chat content redacted. */
  'app:diagnostics': { input: z.void(), output: z.string() },

  'quick:hide': { input: z.void(), output: z.void() },
  'quick:resize': { input: z.object({ height: z.number().int().min(60).max(900) }), output: z.void() },
  /** Shows the main window on this conversation (Quick Ask → "Open in full window"). */
  'quick:openInMain': { input: z.object({ conversationId: id }), output: z.void() },
  'capture:source': { input: z.void(), output: z.object({ dataUrl: z.string(), width: z.number(), height: z.number() }) },
  /** Region selected in the capture overlay (CSS pixels of the overlay), or null to cancel. */
  'capture:finish': {
    input: z.object({ rect: z.object({ x: z.number(), y: z.number(), width: z.number().positive(), height: z.number().positive() }).nullable() }),
    output: z.void(),
  },

  /** Speech → text through a connected provider. */
  'voice:transcribe': { input: z.object({ data: z.string().max(35_000_000), mimeType: z.string().max(64) }), output: z.object({ text: z.string() }) },
  /** Generates an image and adds it to the chat as a prompt → image exchange. */
  /** With editOf: changes that earlier image (an attachment id) instead of starting from scratch. */
  'images:generate': { input: z.object({ conversationId: id, prompt: z.string().trim().min(1).max(4000), editOf: z.string().uuid().optional() }), output: z.void() },
  /** Native save dialog for a stored image. */
  'files:saveImage': { input: z.object({ attachmentId: z.string().uuid(), mimeType: z.string().max(32), name: z.string().max(200) }), output: z.object({ saved: z.boolean() }) },
  /** Restarts into a downloaded update. */
  'update:install': { input: z.void(), output: z.void() },
  /** Version of a downloaded update waiting for a restart, if any. */
  'update:state': { input: z.void(), output: out<UpdateState>() },
  /** Checks GitHub now (Help → Check for Updates). */
  'update:check': { input: z.void(), output: z.void() },
  /** App lock. Only these (and appearance:get) work while locked. */
  'lock:status': { input: z.void(), output: out<{ enabled: boolean; locked: boolean; biometric: boolean }>() },
  'lock:unlock': { input: z.object({ password: z.string().max(256).optional(), biometric: z.boolean().optional() }), output: out<{ ok: boolean; error?: string }>() },
  'lock:set': { input: z.object({ password: z.string().min(4).max(256).nullable(), current: z.string().max(256).optional() }), output: out<{ ok: boolean; error?: string }>() },
  'lock:lockNow': { input: z.void(), output: z.void() },
  /** Per-bot Linux sandbox (WSL 2 distro or Docker/Podman container). */
  'sandbox:status': { input: z.object({ botId: id }), output: out<{ backend: 'wsl' | 'docker' | 'podman' | null; reason: string | null; exists: boolean }>() },
  /** Creates the sandbox now (otherwise it's created on first use). */
  'sandbox:create': { input: z.object({ botId: id }), output: z.void() },
  /** Deletes the sandbox and everything in it. */
  'sandbox:remove': { input: z.object({ botId: id }), output: z.void() },
  'sandbox:activity': { input: z.object({ botId: id }), output: out<SandboxActivity[]>() },
  'sandbox:list': { input: z.object({ botId: id, path: z.string().max(4096) }), output: out<SandboxFile[]>() },
  /** Save dialog for a file in the sandbox. */
  'sandbox:download': { input: z.object({ botId: id, path: z.string().min(1).max(4096) }), output: z.object({ saved: z.boolean() }) },
  /** Pick files on this computer and copy them into a sandbox folder. */
  'sandbox:upload': { input: z.object({ botId: id, dir: z.string().max(4096) }), output: z.object({ uploaded: z.number() }) },
  /** A command typed by the user in the Computer panel. */
  /** Canvas "Run": writes the code into /workspace/.canvas and runs it. */
  'sandbox:runCode': { input: z.object({ botId: id, lang: z.string().max(40), code: z.string().max(500_000) }), output: z.object({ code: z.number().nullable(), output: z.string() }) },
  'sandbox:exec': { input: z.object({ botId: id, command: z.string().min(1).max(10_000) }), output: z.object({ code: z.number().nullable(), output: z.string() }) },
  /** Local OpenAI-compatible server (127.0.0.1 only). */
  /** The `zer0` terminal command (bundled CLI): is it installed, and install it for this user. */
  'cli:status': { input: z.void(), output: out<{ launcher: string; installed: boolean; onPath: boolean; shadowedBy: string | null }>() },
  'cli:install': { input: z.void(), output: out<{ launcher: string; installed: boolean; onPath: boolean; shadowedBy: string | null }>() },
  'localApi:get': { input: z.void(), output: out<LocalApiStatus>() },
  'localApi:set': { input: z.object({ enabled: z.boolean(), port: z.number().int().min(1024).max(65535) }), output: out<LocalApiStatus>() },
  'localApi:newToken': { input: z.void(), output: out<LocalApiStatus>() },
  'models:all': { input: z.void(), output: out<ModelGroup[]>() },
  'settings:get': { input: z.object({ key: z.string().max(64) }), output: out<unknown>() },
  'settings:set': {
    input: z.discriminatedUnion('key', [
      z.object({ key: z.literal('defaultModel'), value: modelRefSchema.nullable() }),
      z.object({ key: z.literal('theme'), value: z.enum(['system', 'dark', 'light']) }),
      z.object({ key: z.literal('onboarded'), value: z.boolean() }),
      z.object({ key: z.literal('a1111Url'), value: z.string().url().max(200).regex(/^https?:\/\//) }),
      z.object({ key: z.literal('quickAskHotkey'), value: z.string().min(1).max(64) }),
      z.object({ key: z.literal('launchAtLogin'), value: z.boolean() }),
      z.object({ key: z.literal('crashReports'), value: z.boolean() }),
      z.object({ key: z.literal('startMinimized'), value: z.boolean() }),
      z.object({ key: z.literal('closeToTray'), value: z.boolean() }),
      z.object({ key: z.literal('notifications'), value: z.boolean() }),
      z.object({ key: z.literal('spellcheck'), value: z.boolean() }),
      z.object({ key: z.literal('autoUpdate'), value: z.boolean() }),
      z.object({ key: z.literal('installOnQuit'), value: z.boolean() }),
      z.object({ key: z.literal('answerLength'), value: z.enum(['concise', 'balanced', 'detailed']) }),
      z.object({ key: z.literal('replyLanguage'), value: z.string().trim().max(40) }),
      z.object({ key: z.literal('autoWebSearch'), value: z.boolean() }),
      z.object({ key: z.literal('memoryEnabled'), value: z.boolean() }),
    ]),
    output: z.void(),
  },

  /** Persists the user message, streams the reply over 'chat:chunks', persists it on finish. */
  'chat:send': {
    input: z
      .object({
        conversationId: id,
        text: z.string().min(1).max(200_000).optional(),
        model: modelRefSchema.optional(),
        reasoning: z.boolean().optional(),
        /** Edit-and-resend: the new user message becomes a sibling under this parent (null = root). */
        parentId: id.nullable().optional(),
        /** Regenerate: reply again to this existing user message. */
        replyTo: id.optional(),
        attachments: z.array(attachmentInputSchema).max(10).optional(),
        /** @mention: answer this one message as another bot (its instructions and model). */
        asBot: id.optional(),
        /** Composer toggles: all configured tools / just web search. */
        tools: z.boolean().optional(),
        search: z.boolean().optional(),
        /** Per-chat memory switch (only matters when memory is enabled in Settings). */
        memory: z.boolean().optional(),
        /** Deep research: many searches and sources, then a cited report. */
        research: z.boolean().optional(),
      })
      .refine((v) => v.text !== undefined || v.replyTo !== undefined, 'text or replyTo is required'),
    output: z.object({ streamId: z.string(), userMessageId: z.string(), assistantMessageId: z.string(), model: z.string() }),
  },
} as const;

export type IpcContract = typeof ipcContract;
export type IpcChannel = keyof IpcContract;
export type IpcInput<C extends IpcChannel> = z.input<IpcContract[C]['input']>;
export type IpcOutput<C extends IpcChannel> = z.output<IpcContract[C]['output']>;

export const IPC_CHANNELS = Object.keys(ipcContract) as IpcChannel[];

/** Events pushed from main to renderer. */
export interface IpcEvents {
  'chat:chunks': { streamId: string; conversationId?: string; messageId?: string; chunks: UnifiedChunk[]; done: boolean };
  /** Something changed in bots/conversations; refetch lists. */
  'data:changed': { scope: 'bots' | 'providers' };
  'menu:command': { command: MenuCommand };
  /** Open a bot/conversation in the main window, optionally prefilling the composer. */
  navigate: { botId?: string; conversationId?: string; prompt?: string };
  /** Prefill Quick Ask (clipboard text, or a screenshot). */
  'quick:prefill': { text?: string; image?: { name: string; mimeType: 'image/png'; data: string } };
  'quick:shown': Record<string, never>;
  /** Local engine status: downloads progress, loaded model. */
  'engine:changed': LocalStatus;
  /** A tool wants to run and needs the user's OK. */
  'tool:approval': { requestId: string; conversationId: string; tool: string; title: string; risk: string; args: string };
  'tool:approval-done': { requestId: string };
  'knowledge:changed': { botId: string };
  'appearance:changed': Appearance;
  'mcp:changed': Record<string, never>;
  /** The user said "remember that …": offer to save it (nothing is stored until they approve). */
  'memory:proposal': { conversationId: string; content: string };
  'update:state': UpdateState;
  'sandbox:activity': { botId: string; entry: SandboxActivity };
  'account:changed': AccountStatus;
  'search:status': { state: 'absent' | 'installing' | 'starting' | 'ready' | 'error' | 'unavailable'; message: string | null };
  'memory:changed': Record<string, never>;
  'ollama:progress': { model: string; status: string; completed?: number; total?: number; done?: boolean; error?: string };
}
export type MenuCommand = 'checkUpdates' | 'whatsNew' | 'newPrivateChat' | 'newChat' | 'newBot' | 'search' | 'toggleSidebar' | 'settings' | 'modelPicker' | 'compare' | 'prompts' | 'shortcuts' | 'about' | 'appearance' | 'canvas';
export type IpcEvent = keyof IpcEvents;
export const IPC_EVENTS: IpcEvent[] = ['chat:chunks', 'data:changed', 'menu:command', 'navigate', 'quick:prefill', 'quick:shown', 'engine:changed', 'ollama:progress', 'tool:approval', 'tool:approval-done', 'knowledge:changed', 'appearance:changed', 'mcp:changed', 'memory:proposal', 'memory:changed', 'update:state', 'sandbox:activity', 'search:status', 'account:changed'];

export interface ToolsConfig {
  search: { kind: 'local' | 'free' | 'tavily' | 'brave' | 'searxng'; baseUrl?: string; masked: string | null } | null;
  grantedFolders: string[];
  trustedTools: string[];
  stepLimit: number;
  available: { name: string; title: string; risk: string }[];
}

export interface LocalApiStatus {
  enabled: boolean;
  port: number;
  token: string;
  running: boolean;
  error: string | null;
}

export interface ProviderSummary {
  id: string;
  displayName: string;
  authMethods: string[];
  keyUrl?: string;
  baseUrl: string | null;
  enabled: boolean;
  custom: boolean;
  local: boolean;
  /** Masked key, or null if none saved. Never the real key. */
  masked: string | null;
  modelIds: string[];
  /** Offers an official "Sign in with …" button. */
  oauth: boolean;
}

/** What the preload exposes on `window.zer0bot`. */
export interface Zer0botBridge {
  invoke<C extends IpcChannel>(
    channel: C,
    ...args: IpcInput<C> extends void ? [] : [IpcInput<C>]
  ): Promise<IpcOutput<C>>;
  /** Subscribe to a main-process event. Returns an unsubscribe function. */
  on<E extends IpcEvent>(event: E, listener: (payload: IpcEvents[E]) => void): () => void;
}

/** Show only enough of a key to recognise it: `sk-…abcd`. */
export function maskSecret(secret: string): string {
  const tail = secret.slice(-4);
  const dash = secret.indexOf('-');
  const prefix = dash > 0 && dash <= 8 ? secret.slice(0, dash + 1) : '';
  return secret.length <= 8 ? '••••' : `${prefix}…${tail}`;
}
