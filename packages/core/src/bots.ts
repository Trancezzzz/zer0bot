import type { ChatSettings } from './schemas';
import type { ContentPart } from './chat';
export type { AttachmentInput, BotInput, ChatSettings, PromptInput } from './schemas';

/** "providerId/modelId". Model ids may contain "/", so split on the first one only. */
export type ModelRef = string;
export const toModelRef = (providerId: string, modelId: string): ModelRef => `${providerId}/${modelId}`;
export function parseModelRef(ref: string): { providerId: string; modelId: string } | null {
  const i = ref.indexOf('/');
  return i > 0 && i < ref.length - 1 ? { providerId: ref.slice(0, i), modelId: ref.slice(i + 1) } : null;
}


export interface BotSummary {
  id: string;
  name: string;
  avatar: string | null;
  color: string;
  systemPrompt: string;
  defaultModel: ModelRef | null;
  pinned: boolean;
  enabledTools: string[] | null;
  /** Conversation starters shown on an empty chat (the bot's own; none by default). */
  starters: string[];
  /** Sampling temperature; null = the model's default. */
  temperature: number | null;
  /** Max reply length in tokens; null = the model's default. */
  maxTokens: number | null;
  /** The bot's own Linux sandbox; fullAccess = its commands run without asking. */
  sandbox: { enabled: boolean; fullAccess: boolean };
  contextMessages: number | null;
  think: boolean;
  /** Most recent conversation with this bot. */
  conversationId: string | null;
  lastMessage: string | null;
  lastAt: number | null;
  streaming: boolean;
}

/** Parts stored in the DB: request parts plus display-only notices/errors and image references. */
export type StoredPart =
  | ContentPart
  | { type: 'error'; message: string }
  | { type: 'notice'; message: string }
  /** Image saved in the app-data attachments folder; resolved to an `image` part when sent. */
  | { type: 'image_ref'; attachmentId: string; mimeType: string; name: string };

export const IMAGE_TYPES = ['image/png', 'image/jpeg', 'image/webp', 'image/gif'] as const;
export const MAX_IMAGE_BYTES = 10 * 1024 * 1024;
export const MAX_FILE_TEXT = 1_000_000;


/** Desktop preferences (Settings → Desktop). */
export interface DesktopSettings {
  quickAskHotkey: string;
  launchAtLogin: boolean;
  startMinimized: boolean;
  closeToTray: boolean;
  notifications: boolean;
  /** Underline misspellings while typing. */
  spellcheck: boolean;
  /** Check GitHub for updates in the background (a manual check always works). */
  autoUpdate: boolean;
  /** A downloaded update installs when the app quits, even if "Restart" wasn't clicked. */
  installOnQuit: boolean;
  /** How long answers are by default. */
  answerLength: 'concise' | 'balanced' | 'detailed';
  /** Always answer in this language ('' = the language the user writes in). */
  replyLanguage: string;
  /** Search the web first for time-sensitive questions (local and older models). */
  autoWebSearch: boolean;
}
export const DEFAULT_DESKTOP_SETTINGS: DesktopSettings = {
  quickAskHotkey: 'Alt+Space',
  launchAtLogin: false,
  startMinimized: false,
  closeToTray: false,
  notifications: true,
  spellcheck: true,
  autoUpdate: true,
  installOnQuit: true,
  answerLength: 'balanced',
  replyLanguage: '',
  autoWebSearch: true,
};


export interface StoredMessage {
  id: string;
  parentId: string | null;
  role: 'user' | 'assistant' | 'tool';
  content: StoredPart[];
  providerId: string | null;
  modelId: string | null;
  finishReason: string | null;
  createdAt: number;
  usage?: { inputTokens: number; outputTokens: number; costUsd: number | null; latencyMs: number | null };
  /** All versions of this message (same parent), oldest first. Includes this one. */
  siblingIds: string[];
  /** Your thumbs up (1) or down (-1) on a reply, with an optional note. Stored only on this device. */
  feedback?: { rating: 1 | -1; note: string | null };
}

export interface ConversationSummary {
  id: string;
  /** The bot this chat is with (null for the rare chat without one). */
  botId: string | null;
  title: string;
  pinned: boolean;
  updatedAt: number;
  localOnly: boolean;
  archived: boolean;
  /** Never listed, synced or used for memory; gone when the app restarts. */
  isPrivate: boolean;
  /** Extra instructions for just this chat, added after the bot's and project's. */
  instructions: string | null;
  settings: ChatSettings;
  /** The project this chat is filed under: its instructions and default model apply. */
  project: { id: string; name: string; defaultModel: string | null } | null;
}

/** A chat found by search or listed in a project, across bots. */
export interface ChatHit {
  id: string;
  title: string;
  botId: string;
  botName: string;
  updatedAt: number;
  projectId: string | null;
}

/** Projects group chats (from any bot) with shared instructions and a default model. */
export interface ProjectSummary {
  id: string;
  name: string;
  instructions: string;
  defaultModel: string | null;
  chatCount: number;
  updatedAt: number;
}

export type ThemeSetting = 'system' | 'dark' | 'light';

export interface ModelGroup {
  providerId: string;
  providerName: string;
  local: boolean;
  models: { id: string; displayName: string; contextWindow?: number; vision: boolean; tools: boolean; reasoning: boolean; pricing?: { input: number; output: number }; knowledge?: string }[];
  error?: string;
}

/** Avatars used by starter bots before icons replaced glyphs; mapped on startup. */
export const LEGACY_AVATARS: Record<string, string> = { '⌘': 'code', '✎': 'pen-line', '?': 'graduation-cap', '∑': 'chart-column', '文': 'languages' };

export const BOT_COLORS = ['#00E5FF', '#7C6CF2', '#A855F7', '#F97316', '#22C55E', '#3B82F6', '#EC4899', '#EAB308'];

export interface SavedPrompt {
  id: string;
  name: string;
  body: string;
  tags: string[];
  favorite: boolean;
  updatedAt: number;
}

/** `{{variable}}` names in a saved prompt, in order of first appearance. */
const VARIABLE = /\{\{\s*([\w -]{1,40}?)\s*\}\}/g;
export const promptVariables = (body: string) => [...new Set([...body.matchAll(VARIABLE)].map((m) => m[1]!))];
export const fillPrompt = (body: string, values: Record<string, string>) => body.replace(VARIABLE, (_, k: string) => values[k] ?? '');

export interface KnowledgeSourceSummary {
  id: string;
  kind: 'file' | 'folder';
  name: string;
  path: string;
  watched: boolean;
  status: 'queued' | 'indexing' | 'ready' | 'error';
  error: string | null;
  files: number;
  failedFiles: { path: string; error: string }[];
  chunks: number;
  /** Indexed with an embedding model (meaning-based search), not just keywords. */
  semantic: boolean;
  /** The embedding model changed since indexing: re-index for best results. */
  stale: boolean;
  progress: { done: number; total: number } | null;
  /** A read-only copy synced from another device (its files aren't on this one). */
  synced: boolean;
}

export interface KnowledgeHit {
  chunkId: number;
  text: string;
  location: string | null;
  path: string;
  name: string;
  score: number;
}

export interface EmbeddingChoice {
  current: string | null;
  options: { ref: string; label: string; local: boolean }[];
}

/** Look-and-feel preferences (Settings → Appearance). Applied to every window. */
export const THEME_PRESETS = ['graphite', 'obsidian', 'zer0', 'nord', 'midnight'] as const;
export type ThemePreset = (typeof THEME_PRESETS)[number];

export interface Appearance {
  preset: ThemePreset;
  /** Custom accent (#rrggbb) or null for the preset's own. */
  accent: string | null;
  /** Base font size in px (text scales from it). */
  fontSize: number;
  density: 'comfortable' | 'compact';
  /** Whole-app zoom (0.8–1.5). */
  scale: number;
  reduceMotion: 'system' | 'on' | 'off';
  contrast: 'normal' | 'more';
  sidebarWidth: number;
  /** Max width of the conversation column. */
  chatWidth: 'narrow' | 'default' | 'wide' | 'full';
  /** Bubbles, or a plain transcript without backgrounds. */
  messageStyle: 'bubbles' | 'plain';
  /** 'mod-enter': Ctrl/⌘+Enter sends and Enter adds a line. */
  sendKey: 'enter' | 'mod-enter';
  /** Model name, tokens, latency and cost under replies. */
  messageDetails: boolean;
  /** Wrap long lines in code blocks instead of scrolling sideways. */
  codeWrap: boolean;
  /** Keep scrolling to the bottom while a reply streams. */
  followReplies: boolean;
}

export const DEFAULT_APPEARANCE: Appearance = {
  preset: 'graphite',
  accent: null,
  fontSize: 15,
  density: 'comfortable',
  scale: 1,
  reduceMotion: 'system',
  contrast: 'normal',
  sidebarWidth: 288,
  chatWidth: 'default',
  messageStyle: 'plain',
  sendKey: 'enter',
  messageDetails: true,
  codeWrap: false,
  followReplies: true,
};


/** Window background per preset (avoids a flash of the wrong colour before CSS loads). */
export const PRESET_BACKGROUND: Record<ThemePreset, { dark: string; light: string }> = {
  graphite: { dark: '#191919', light: '#f5f5f4' },
  obsidian: { dark: '#161616', light: '#f6f6f6' },
  zer0: { dark: '#0a0a0b', light: '#fafafa' },
  nord: { dark: '#242933', light: '#e5e9f0' },
  midnight: { dark: '#0d1117', light: '#f6f8fa' },
};

export interface McpServerConfig {
  id: string;
  name: string;
  transport: 'stdio' | 'http';
  command?: string;
  args?: string[];
  /** Non-secret env vars. Secret ones are stored encrypted, separately. */
  env?: Record<string, string>;
  url?: string;
  headers?: Record<string, string>;
  enabled: boolean;
}

export interface McpServerStatus {
  id: string;
  status: 'connecting' | 'connected' | 'disconnected' | 'error' | 'disabled';
  error?: string;
  tools: { name: string; title: string }[];
}

/**
 * How Canvas "Run" executes code in a bot's Linux sandbox (Alpine): the file to write and the
 * command to run it, installing the language on first use.
 */
export const CANVAS_RUNNERS: Record<string, { ext: string; cmd: string }> = {
  python: { ext: 'py', cmd: 'command -v python3 >/dev/null || apk add -q python3 >/dev/null; python3 main.py' },
  javascript: { ext: 'js', cmd: 'command -v node >/dev/null || apk add -q nodejs >/dev/null; node main.js' },
  typescript: { ext: 'ts', cmd: 'command -v node >/dev/null || apk add -q nodejs npm >/dev/null; npx -y tsx main.ts' },
  bash: { ext: 'sh', cmd: 'command -v bash >/dev/null || apk add -q bash >/dev/null; bash main.sh' },
  sh: { ext: 'sh', cmd: 'sh main.sh' },
  ruby: { ext: 'rb', cmd: 'command -v ruby >/dev/null || apk add -q ruby >/dev/null; ruby main.rb' },
  go: { ext: 'go', cmd: 'command -v go >/dev/null || apk add -q go >/dev/null; go run main.go' },
};
export const canvasRunner = (lang: string) => CANVAS_RUNNERS[{ py: 'python', js: 'javascript', ts: 'typescript', shell: 'bash' }[lang.toLowerCase()] ?? lang.toLowerCase()] ?? null;

export interface CanvasDoc {
  id: string;
  conversationId: string;
  title: string;
  /** Code language, or "markdown" for documents. */
  lang: string;
  content: string;
  versionId: string | null;
  updatedAt: number;
}

export interface CanvasVersion {
  id: string;
  content: string;
  note: string | null;
  createdAt: number;
}

/** zer0bot account + encrypted sync, as shown in Settings → Account. */
/** A prompt zer0bot runs on its own on a schedule; each run lands in a new chat and notifies you. */
export interface ScheduledTask {
  id: string;
  name: string;
  prompt: string;
  botId: string;
  every: 'hour' | 'day' | 'weekday' | 'week';
  /** "HH:MM" local time (for hourly, only the minutes count). */
  time: string;
  /** Weekly: 0 = Sunday … 6 = Saturday. */
  day: number | null;
  enabled: boolean;
  /** Run in deep research mode. */
  research: boolean;
  lastRun: number | null;
  createdAt: number;
}

/** Auto-update progress, shown as a progress toast and a "Restart to update" dialog. */
export interface UpdateState {
  status: 'idle' | 'checking' | 'none' | 'downloading' | 'ready' | 'error' | 'unsupported';
  current: string;
  version?: string;
  /** Plain-text release notes. */
  notes?: string | null;
  percent?: number;
  error?: string;
  checkedAt?: number;
}

/** The user's place, shared with bots for weather, time and "near me" questions. */
export interface UserLocation {
  name: string;
  latitude: number;
  longitude: number;
  timezone: string;
  units?: 'metric' | 'imperial';
  /** Detected from the internet connection (kept up to date) rather than typed by the user. */
  auto?: boolean;
}

export interface AccountStatus {
  /** False when this build has no account server configured. */
  configured: boolean;
  user: { email: string | null; provider: string } | null;
  /** needs-passphrase: signed in, but this device hasn't unlocked sync yet. */
  sync: 'off' | 'needs-passphrase' | 'on' | 'syncing';
  lastSync: number | null;
  /** Local changes not uploaded yet. */
  pending: number;
  message: string | null;
  /** Social sign-ins the server has enabled (email links always work when configured). */
  socialSignIn: ('google' | 'github')[];
}

/** One command in a bot's sandbox activity log. */
export interface SandboxActivity {
  id: string;
  at: number;
  /** Who ran it: the bot (a tool call) or you (the Computer panel). */
  source: 'bot' | 'you';
  command: string;
  /** Combined stdout/stderr, last 8,000 characters. */
  output: string;
  code: number | null;
  running: boolean;
  ms?: number;
}

export interface SandboxFile {
  name: string;
  dir: boolean;
  size: number;
  modified: number;
}

export interface MemoryItem {
  id: string;
  content: string;
  updatedAt: number;
}

export interface UsageSummary {
  month: { key: string; costUsd: number; inputTokens: number; outputTokens: number; messages: number };
  months: { key: string; costUsd: number; inputTokens: number; outputTokens: number }[];
  byProvider: { providerId: string; costUsd: number; tokens: number; messages: number }[];
  byModel: { model: string; costUsd: number; tokens: number; messages: number }[];
  byChat: { conversationId: string; title: string; costUsd: number; tokens: number }[];
  /** Monthly budget in USD, or null for none. */
  budget: number | null;
}
