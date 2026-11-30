import type { ContentPart } from './chat';
import type { BotInput } from './schemas';
export type { AttachmentInput, BotInput, PromptInput } from './schemas';
import { DEFAULT_SYSTEM_PROMPT } from './brand';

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
  builtin: boolean;
  enabledTools: string[] | null;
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
}
export const DEFAULT_DESKTOP_SETTINGS: DesktopSettings = {
  quickAskHotkey: 'Alt+Space',
  launchAtLogin: false,
  startMinimized: false,
  closeToTray: false,
  notifications: true,
};

/** Suggestion chips per starter bot; custom bots get the general set. */
export const BOT_SUGGESTIONS: Record<string, string[]> = {
  zer0bot: ['Explain a concept like I’m new to it', 'Help me decide between two options', 'Draft a short, friendly email', 'Plan a weekend side project'],
  Coder: ['Review this code for bugs', 'Write a regex that matches ISO dates', 'Explain async/await with an example', 'Set up a TypeScript project from scratch'],
  Writer: ['Tighten this paragraph', 'Write three subject lines for a launch email', 'Turn these notes into a blog intro', 'Make this sound friendlier'],
  Tutor: ['Teach me how compound interest works', 'Quiz me on French verbs', 'Explain photosynthesis simply', 'Help me understand Big-O notation'],
  Analyst: ['Compare three laptop options in a table', 'Estimate the market size for a coffee app', 'Find the flaws in this argument', 'Build a simple monthly budget'],
  Translator: ['Translate this to Spanish', 'What does “saudade” mean?', 'Make this English sound natural', 'Translate and explain the idioms'],
};
export const suggestionsFor = (bot: { name: string; builtin: boolean }) => (bot.builtin && BOT_SUGGESTIONS[bot.name]) || BOT_SUGGESTIONS['zer0bot']!;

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
}

export interface ConversationSummary {
  id: string;
  title: string;
  pinned: boolean;
  updatedAt: number;
  localOnly: boolean;
}

export type ThemeSetting = 'system' | 'dark' | 'light';

export interface ModelGroup {
  providerId: string;
  providerName: string;
  local: boolean;
  models: { id: string; displayName: string; contextWindow?: number; vision: boolean; tools: boolean; reasoning: boolean; pricing?: { input: number; output: number } }[];
  error?: string;
}

/** Avatars used by starter bots before icons replaced glyphs; mapped on startup. */
export const LEGACY_AVATARS: Record<string, string> = { '⌘': 'code', '✎': 'pen-line', '?': 'graduation-cap', '∑': 'chart-column', '文': 'languages' };

export const BOT_COLORS = ['#00E5FF', '#7C6CF2', '#A855F7', '#F97316', '#22C55E', '#3B82F6', '#EC4899', '#EAB308'];

/** Seeded on first launch (spec §8.6 starters). */
export const STARTER_BOTS: (BotInput & { builtin: true })[] = [
  { name: 'zer0bot', avatar: null, color: '#00E5FF', systemPrompt: DEFAULT_SYSTEM_PROMPT, pinned: true, builtin: true },
  {
    name: 'Coder', avatar: 'code', color: '#7C6CF2', pinned: true, builtin: true,
    systemPrompt: 'You are Coder, a senior software engineer. Give working code first, then a short explanation. Prefer the simplest correct solution, point out bugs and edge cases, and say when you are unsure.',
  },
  {
    name: 'Writer', avatar: 'pen-line', color: '#A855F7', pinned: true, builtin: true,
    systemPrompt: 'You are Writer, a sharp editor and copywriter. Write clearly and concretely, match the requested tone, cut filler, and offer one alternative when it helps.',
  },
  {
    name: 'Tutor', avatar: 'graduation-cap', color: '#3B82F6', builtin: true,
    systemPrompt: 'You are Tutor, a patient teacher. Check what the learner already knows, explain step by step with small examples, and end with a quick question to confirm understanding.',
  },
  {
    name: 'Analyst', avatar: 'chart-column', color: '#F97316', builtin: true,
    systemPrompt: 'You are Analyst. Break problems down, state assumptions, show your reasoning with numbers, and separate facts from estimates. Use tables when comparing options.',
  },
  {
    name: 'Translator', avatar: 'languages', color: '#22C55E', builtin: true,
    systemPrompt: 'You are Translator. Translate faithfully and naturally, keep formatting, and note idioms or ambiguity briefly. If no target language is given, translate to English.',
  },
];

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
