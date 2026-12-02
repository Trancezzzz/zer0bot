import { z } from 'zod';

/** Unified message format. Adapters translate to/from each provider's native API. */
export const contentPartSchema = z.discriminatedUnion('type', [
  z.object({ type: z.literal('text'), text: z.string() }),
  z.object({ type: z.literal('image'), mimeType: z.string(), data: z.string() }), // base64
  z.object({ type: z.literal('file'), name: z.string(), mimeType: z.string(), text: z.string() }), // extracted text
  z.object({ type: z.literal('reasoning'), text: z.string() }),
  z.object({ type: z.literal('tool_call'), id: z.string(), name: z.string(), arguments: z.string() }),
  z.object({ type: z.literal('tool_result'), toolCallId: z.string(), name: z.string(), content: z.string(), isError: z.boolean().optional() }),
  z.object({ type: z.literal('citation'), url: z.string(), title: z.string().optional() }),
]);
export type ContentPart = z.infer<typeof contentPartSchema>;

export const roleSchema = z.enum(['user', 'assistant', 'tool']);
export const unifiedMessageSchema = z.object({ role: roleSchema, content: z.array(contentPartSchema) });
export type UnifiedMessage = z.infer<typeof unifiedMessageSchema>;

export const toolDefSchema = z.object({
  name: z.string(),
  description: z.string(),
  parameters: z.record(z.string(), z.unknown()), // JSON Schema object
});
export type ToolDef = z.infer<typeof toolDefSchema>;

export const unifiedChatRequestSchema = z.object({
  model: z.string().min(1),
  system: z.string().optional(),
  messages: z.array(unifiedMessageSchema),
  tools: z.array(toolDefSchema).optional(),
  temperature: z.number().min(0).max(2).optional(),
  maxTokens: z.number().int().positive().optional(),
  reasoning: z.boolean().optional(),
});
export type UnifiedChatRequest = z.infer<typeof unifiedChatRequestSchema>;

export type FinishReason = 'stop' | 'length' | 'tool_calls' | 'content_filter' | 'error' | 'aborted';

export type UnifiedChunk =
  | { type: 'text'; delta: string }
  | { type: 'reasoning'; delta: string }
  /** Emitted once per call, fully assembled. */
  | { type: 'tool_call'; id: string; name: string; arguments: string }
  | { type: 'citation'; url: string; title?: string }
  | { type: 'usage'; inputTokens: number; outputTokens: number }
  | { type: 'notice'; message: string }
  | { type: 'finish'; reason: FinishReason }
  | { type: 'error'; message: string };

export interface Credentials {
  apiKey?: string;
  baseUrl?: string;
  headers?: Record<string, string>;
}

export interface ModelCapabilities {
  vision: boolean;
  tools: boolean;
  reasoning: boolean;
  local: boolean;
}

export interface ModelInfo {
  id: string;
  providerId: string;
  displayName: string;
  contextWindow?: number;
  capabilities: ModelCapabilities;
  /** USD per million tokens. */
  pricing?: { input: number; output: number };
  /** Roughly where the model's built-in knowledge ends ("YYYY-MM"): its published cutoff, else its release month. */
  knowledge?: string;
}

export type AuthMethod = 'api_key' | 'oauth' | 'none' | 'custom_base_url';

export interface ChatProvider {
  id: string;
  displayName: string;
  authMethods: AuthMethod[];
  /** Page where users create an API key (opened in the system browser). */
  keyUrl?: string;
  listModels(creds: Credentials, signal?: AbortSignal): Promise<ModelInfo[]>;
  streamChat(req: UnifiedChatRequest, creds: Credentials, signal: AbortSignal): AsyncIterable<UnifiedChunk>;
  embed?(input: string[], creds: Credentials, model?: string): Promise<number[][]>;
  supports: { vision: boolean; tools: boolean; reasoning: boolean; json: boolean; embeddings: boolean; audio: boolean };
}

export function costUsd(model: Pick<ModelInfo, 'pricing'> | undefined, inputTokens: number, outputTokens: number): number | null {
  if (!model?.pricing) return null;
  return (inputTokens * model.pricing.input + outputTokens * model.pricing.output) / 1_000_000;
}

export function messageText(m: { content: ContentPart[] }): string {
  return m.content.map((p) => (p.type === 'text' ? p.text : '')).join('');
}
