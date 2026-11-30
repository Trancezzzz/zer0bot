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
});
export type BotInput = z.infer<typeof botInputSchema>;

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
});
