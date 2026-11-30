import { z } from 'zod';
import { botInputSchema, modelRefSchema, type BotSummary, type ConversationSummary, type ModelGroup, type StoredMessage } from './bots';
import { unifiedChatRequestSchema, type ModelInfo, type UnifiedChunk } from './chat';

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

  'chat:stream': {
    input: z.object({ streamId: z.uuid(), providerId, request: unifiedChatRequestSchema }),
    output: z.void(),
  },
  /** `streamId` may also be a conversation id. */
  'chat:stop': { input: z.object({ streamId: z.string().max(64) }), output: z.void() },

  'bots:list': { input: z.void(), output: out<BotSummary[]>() },
  'bots:create': { input: botInputSchema, output: z.object({ id: z.string() }) },
  'bots:update': { input: botInputSchema.partial().extend({ id }), output: z.void() },
  'bots:delete': { input: z.object({ id }), output: z.void() },
  /** Opens the bot's latest conversation, creating one if needed. */
  'bots:open': { input: z.object({ id, fresh: z.boolean().optional() }), output: z.object({ conversationId: z.string() }) },

  'conversations:messages': { input: z.object({ conversationId: id }), output: out<StoredMessage[]>() },
  'conversations:clear': { input: z.object({ conversationId: id }), output: z.void() },
  'conversations:list': { input: z.object({ botId: id }), output: out<ConversationSummary[]>() },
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

  'models:all': { input: z.void(), output: out<ModelGroup[]>() },
  'settings:get': { input: z.object({ key: z.string().max(64) }), output: out<unknown>() },
  'settings:set': {
    input: z.discriminatedUnion('key', [
      z.object({ key: z.literal('defaultModel'), value: modelRefSchema.nullable() }),
      z.object({ key: z.literal('theme'), value: z.enum(['system', 'dark', 'light']) }),
      z.object({ key: z.literal('onboarded'), value: z.boolean() }),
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
  'chat:chunks': { streamId: string; conversationId?: string; chunks: UnifiedChunk[]; done: boolean };
  /** Something changed in bots/conversations; refetch lists. */
  'data:changed': { scope: 'bots' | 'providers' };
  'menu:command': { command: MenuCommand };
}
export type MenuCommand = 'newChat' | 'newBot' | 'search' | 'toggleSidebar' | 'settings' | 'modelPicker';
export type IpcEvent = keyof IpcEvents;
export const IPC_EVENTS: IpcEvent[] = ['chat:chunks', 'data:changed', 'menu:command'];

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
