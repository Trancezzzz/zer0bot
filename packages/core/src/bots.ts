import { z } from 'zod';
import type { ContentPart } from './chat';
import { DEFAULT_SYSTEM_PROMPT } from './brand';

/** "providerId/modelId". Model ids may contain "/", so split on the first one only. */
export type ModelRef = string;
export const modelRefSchema = z.string().regex(/^[^/]+\/.+$/).max(300);
export const toModelRef = (providerId: string, modelId: string): ModelRef => `${providerId}/${modelId}`;
export function parseModelRef(ref: string): { providerId: string; modelId: string } | null {
  const i = ref.indexOf('/');
  return i > 0 && i < ref.length - 1 ? { providerId: ref.slice(0, i), modelId: ref.slice(i + 1) } : null;
}

export const botInputSchema = z.object({
  name: z.string().trim().min(1).max(48),
  /** Lucide icon name (see the renderer's BOT_ICONS), or null for the ring. */
  avatar: z.string().regex(/^[a-z0-9-]+$/).max(32).nullable().optional(),
  color: z.string().regex(/^#[0-9a-fA-F]{6}$/),
  systemPrompt: z.string().max(20_000),
  defaultModel: modelRefSchema.nullable().optional(),
  pinned: z.boolean().optional(),
});
export type BotInput = z.infer<typeof botInputSchema>;

export interface BotSummary {
  id: string;
  name: string;
  avatar: string | null;
  color: string;
  systemPrompt: string;
  defaultModel: ModelRef | null;
  pinned: boolean;
  builtin: boolean;
  /** Most recent conversation with this bot. */
  conversationId: string | null;
  lastMessage: string | null;
  lastAt: number | null;
  streaming: boolean;
}

/** Parts stored in the DB: request parts plus display-only notices/errors. */
export type StoredPart = ContentPart | { type: 'error'; message: string } | { type: 'notice'; message: string };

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
