import { contextBridge, ipcRenderer, type IpcRendererEvent } from 'electron';
import { IPC_CHANNELS, IPC_EVENTS, type IpcChannel, type Zer0botBridge } from '@zer0bot/core';

const channels = new Set<string>(IPC_CHANNELS);
const events = new Set<string>(IPC_EVENTS);

const bridge = {
  invoke: (channel: IpcChannel, ...args: unknown[]) => {
    if (!channels.has(channel)) return Promise.reject(new Error(`Unknown IPC channel: ${channel}`));
    return ipcRenderer.invoke(channel, args[0]);
  },
  on: (event: string, listener: (payload: unknown) => void) => {
    if (!events.has(event)) throw new Error(`Unknown IPC event: ${event}`);
    // Never hand the raw IpcRendererEvent (which exposes `sender`) to the page.
    const wrapped = (_e: IpcRendererEvent, payload: unknown) => listener(payload);
    ipcRenderer.on(event, wrapped);
    return () => void ipcRenderer.removeListener(event, wrapped);
  },
} as Zer0botBridge;

contextBridge.exposeInMainWorld('zer0bot', bridge);
