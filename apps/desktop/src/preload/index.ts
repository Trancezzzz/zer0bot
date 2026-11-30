import { contextBridge, ipcRenderer } from 'electron';
import { IPC_CHANNELS, type IpcChannel, type Zer0botBridge } from '@zer0bot/core';

const allowed = new Set<string>(IPC_CHANNELS);

const bridge: Zer0botBridge = {
  invoke: (channel: IpcChannel, ...args: unknown[]) => {
    if (!allowed.has(channel)) return Promise.reject(new Error(`Unknown IPC channel: ${channel}`));
    return ipcRenderer.invoke(channel, args[0]);
  },
} as Zer0botBridge;

contextBridge.exposeInMainWorld('zer0bot', bridge);
