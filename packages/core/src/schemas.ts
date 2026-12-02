import { z } from 'zod';
import { IMAGE_TYPES, MAX_IMAGE_BYTES, MAX_FILE_TEXT, THEME_PRESETS } from './bots';

/** Validation schemas (zod). Kept apart from bots.ts so UI code can import constants without zod. */

export const modelRefSchema = z.string().regex(/^[^/]+\/.+$/).max(300);

export const botInputSchema = z.object({
  name: z.string().trim().min(1).max(48),
  /** Lucide icon name (see the renderer's BOT_ICONS), or null for the ring. */
  avatar: z.string().regex(/^[a-z0-9-]+$/).max(32).nullable().optional(),
  color: z.string().regex(/^#[0-9a-fA-F]{6}$/),
  systemPrompt: z.string().max(20_000),
  defaultModel: modelRefSchema.nullable().optional(),
  pinned: z.boolean().optional(),
  /** Tools this bot may use when Tools is on; null/absent = all. */
  enabledTools: z.array(z.string().max(64)).max(200).nullable().optional(),
  starters: z.array(z.string().trim().min(1).max(200)).max(6).optional(),
  temperature: z.number().min(0).max(2).nullable().optional(),
  maxTokens: z.number().int().min(16).max(200_000).nullable().optional(),
  sandbox: z.object({ enabled: z.boolean(), fullAccess: z.boolean() }).optional(),
  /** Send only the last N messages (null = all). Helps small local models. */
  contextMessages: z.number().int().min(2).max(500).nullable().optional(),
  /** Start new chats with Think on. */
  think: z.boolean().optional(),
});
export type BotInput = z.infer<typeof botInputSchema>;

/** Per-chat overrides; anything unset falls back to the bot (then the project / app default). */
export const chatSettingsSchema = z.object({
  model: modelRefSchema.nullable().optional(),
  temperature: z.number().min(0).max(2).nullable().optional(),
  maxTokens: z.number().int().min(16).max(200_000).nullable().optional(),
  contextMessages: z.number().int().min(2).max(500).nullable().optional(),
  think: z.boolean().optional(),
  research: z.boolean().optional(),
  memory: z.boolean().optional(),
});
export type ChatSettings = z.infer<typeof chatSettingsSchema>;

export const attachmentInputSchema = z.discriminatedUnion('type', [
  z.object({ type: z.literal('image'), name: z.string().max(255), mimeType: z.enum(IMAGE_TYPES), data: z.string().max(Math.ceil((MAX_IMAGE_BYTES * 4) / 3) + 4) }),
  z.object({ type: z.literal('file'), name: z.string().max(255), mimeType: z.string().max(128), text: z.string().max(MAX_FILE_TEXT) }),
]);
export type AttachmentInput = z.infer<typeof attachmentInputSchema>;

export const promptInputSchema = z.object({
  name: z.string().trim().min(1).max(80),
  body: z.string().min(1).max(50_000),
  tags: z.array(z.string().trim().min(1).max(32)).max(12).optional(),
  favorite: z.boolean().optional(),
});
export type PromptInput = z.infer<typeof promptInputSchema>;

export const appearanceSchema = z.object({
  preset: z.enum(THEME_PRESETS),
  accent: z.string().regex(/^#[0-9a-fA-F]{6}$/).nullable(),
  fontSize: z.number().int().min(12).max(20),
  density: z.enum(['comfortable', 'compact']),
  scale: z.number().min(0.8).max(1.5),
  reduceMotion: z.enum(['system', 'on', 'off']),
  contrast: z.enum(['normal', 'more']),
  sidebarWidth: z.number().int().min(220).max(480),
  chatWidth: z.enum(['narrow', 'default', 'wide', 'full']),
  messageStyle: z.enum(['bubbles', 'plain']),
  sendKey: z.enum(['enter', 'mod-enter']),
  messageDetails: z.boolean(),
  codeWrap: z.boolean(),
  followReplies: z.boolean(),
});

export const mcpServerInputSchema = z
  .object({
    id: z.string().max(64).optional(),
    name: z.string().trim().min(1).max(40),
    transport: z.enum(['stdio', 'http']),
    command: z.string().max(1024).optional(),
    args: z.array(z.string().max(2048)).max(64).optional(),
    env: z.record(z.string().max(128), z.string().max(4096)).optional(),
    url: z.url().max(2048).optional(),
    headers: z.record(z.string().max(256), z.string().max(4096)).optional(),
    /** Stored encrypted; omitted = keep what's saved. */
    secretEnv: z.record(z.string().max(128), z.string().max(8192)).optional(),
    secretHeaders: z.record(z.string().max(256), z.string().max(8192)).optional(),
    enabled: z.boolean().default(true),
  })
  .refine((v) => (v.transport === 'stdio' ? !!v.command?.trim() : !!v.url), 'stdio servers need a command; HTTP servers need a URL');
export type McpServerInput = z.input<typeof mcpServerInputSchema>;
