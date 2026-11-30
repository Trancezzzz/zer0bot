import { z } from 'zod';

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
    input: z.object({ providerId: z.string().min(1).max(64), secret: z.string().min(1).max(8192) }),
    output: z.object({ masked: z.string() }),
  },
  'secrets:status': {
    input: z.object({ providerId: z.string().min(1).max(64) }),
    output: z.object({ masked: z.string().nullable() }),
  },
  'secrets:delete': {
    input: z.object({ providerId: z.string().min(1).max(64) }),
    output: z.void(),
  },
} as const;

export type IpcContract = typeof ipcContract;
export type IpcChannel = keyof IpcContract;
export type IpcInput<C extends IpcChannel> = z.input<IpcContract[C]['input']>;
export type IpcOutput<C extends IpcChannel> = z.output<IpcContract[C]['output']>;

export const IPC_CHANNELS = Object.keys(ipcContract) as IpcChannel[];

/** What the preload exposes on `window.zer0bot`. */
export interface Zer0botBridge {
  invoke<C extends IpcChannel>(
    channel: C,
    ...args: IpcInput<C> extends void ? [] : [IpcInput<C>]
  ): Promise<IpcOutput<C>>;
}

/** Show only enough of a key to recognise it: `sk-…abcd`. */
export function maskSecret(secret: string): string {
  const tail = secret.slice(-4);
  const dash = secret.indexOf('-');
  const prefix = dash > 0 && dash <= 8 ? secret.slice(0, dash + 1) : '';
  return secret.length <= 8 ? '••••' : `${prefix}…${tail}`;
}
