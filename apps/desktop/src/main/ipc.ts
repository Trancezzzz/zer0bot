import { ipcMain, type IpcMainInvokeEvent } from 'electron';
import { ipcContract, type IpcChannel, type IpcInput, type IpcOutput } from '@zer0bot/core';

type Handlers = {
  [C in IpcChannel]: (input: IpcInput<C>, event: IpcMainInvokeEvent) => IpcOutput<C> | Promise<IpcOutput<C>>;
};

/** Registers every contract channel. Inputs are zod-validated before reaching a handler. */
export function registerIpc(handlers: Handlers, allowed: (channel: IpcChannel) => boolean = () => true): void {
  for (const channel of Object.keys(ipcContract) as IpcChannel[]) {
    const { input } = ipcContract[channel];
    // The mapped Handlers type guarantees this pairing; TS can't correlate it across the loop.
    const handler = handlers[channel] as (i: unknown, e: IpcMainInvokeEvent) => unknown;
    ipcMain.handle(channel, (event, raw: unknown) => {
      if (!event.senderFrame || !isTrustedOrigin(event.senderFrame.url)) throw new Error('Untrusted IPC sender');
      if (!allowed(channel)) throw new Error('zer0bot is locked');
      return handler(input.parse(raw), event);
    });
  }
}

function isTrustedOrigin(url: string): boolean {
  const dev = process.env['ELECTRON_RENDERER_URL'];
  return url.startsWith('file://') || (!!dev && url.startsWith(dev));
}
