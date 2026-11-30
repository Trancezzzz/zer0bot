import { z } from 'zod';
import { unifiedChatRequestSchema, type ModelInfo, type UnifiedChunk } from './chat';

const providerId = z.string().min(1).max(64);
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
  'chat:stop': { input: z.object({ streamId: z.string().max(64) }), output: z.void() },
} as const;

export type IpcContract = typeof ipcContract;
export type IpcChannel = keyof IpcContract;
export type IpcInput<C extends IpcChannel> = z.input<IpcContract[C]['input']>;
export type IpcOutput<C extends IpcChannel> = z.output<IpcContract[C]['output']>;

export const IPC_CHANNELS = Object.keys(ipcContract) as IpcChannel[];

/** Events pushed from main to renderer. */
export interface IpcEvents {
  'chat:chunks': { streamId: string; chunks: UnifiedChunk[]; done: boolean };
}
export type IpcEvent = keyof IpcEvents;
export const IPC_EVENTS: IpcEvent[] = ['chat:chunks'];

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
