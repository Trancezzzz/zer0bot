import { join } from 'node:path';
import { app, BrowserWindow, nativeTheme, safeStorage, session, shell } from 'electron';
import { APP_NAME } from '@zer0bot/core';
import { openDatabase } from './db';
import { registerIpc } from './ipc';
import { buildMenu } from './menu';
import { runStream, stopStream } from './chat-stream';
import { createProviderService } from './providers-service';
import { createSecretStore } from './secrets';
import { loadBounds, trackBounds } from './window-state';

app.setName(APP_NAME);
app.enableSandbox();

if (!app.requestSingleInstanceLock()) app.quit();

const DARK = { bg: '#0A0A0B', symbols: '#EDEDED' };
const LIGHT = { bg: '#FAFAFA', symbols: '#141416' };
const palette = () => (nativeTheme.shouldUseDarkColors ? DARK : LIGHT);
const isMac = process.platform === 'darwin';

function createWindow(): BrowserWindow {
  const { maximized, ...bounds } = loadBounds();
  const win = new BrowserWindow({
    width: 1200,
    height: 800,
    minWidth: 640,
    minHeight: 480,
    ...bounds,
    show: false,
    title: APP_NAME,
    backgroundColor: palette().bg,
    icon: join(app.getAppPath(), 'resources/icon.png'),
    titleBarStyle: 'hidden',
    ...(isMac
      ? { trafficLightPosition: { x: 14, y: 14 } }
      : { titleBarOverlay: { color: '#00000000', symbolColor: palette().symbols, height: 40 } }),
    webPreferences: {
      preload: join(import.meta.dirname, '../preload/index.cjs'),
      contextIsolation: true,
      sandbox: true,
      nodeIntegration: false,
      webSecurity: true,
      spellcheck: true,
    },
  });
  if (maximized) win.maximize();
  trackBounds(win);
  win.once('ready-to-show', () => win.show());

  const devUrl = process.env['ELECTRON_RENDERER_URL'];
  if (!app.isPackaged && devUrl) void win.loadURL(devUrl);
  else void win.loadFile(join(import.meta.dirname, '../renderer/index.html'));
  return win;
}

/** Locks down every webContents: no navigation, no popups, no webviews. Links go to the OS browser. */
app.on('web-contents-created', (_e, contents) => {
  contents.on('will-navigate', (e) => e.preventDefault());
  contents.on('will-attach-webview', (e) => e.preventDefault());
  contents.setWindowOpenHandler(({ url }) => {
    if (/^https?:\/\//i.test(url)) void shell.openExternal(url);
    return { action: 'deny' };
  });
});

app.on('second-instance', () => {
  const win = BrowserWindow.getAllWindows()[0];
  if (win) {
    if (win.isMinimized()) win.restore();
    win.focus();
  } else createWindow();
});

void app.whenReady().then(() => {
  nativeTheme.themeSource = 'system';
  nativeTheme.on('updated', () => {
    if (isMac) return;
    for (const w of BrowserWindow.getAllWindows()) {
      w.setTitleBarOverlay({ color: '#00000000', symbolColor: palette().symbols });
    }
  });
  // Deny camera/mic/notifications/etc. until a feature explicitly asks for them.
  session.defaultSession.setPermissionRequestHandler((_wc, _perm, cb) => cb(false));

  const db = openDatabase(join(app.getPath('userData'), 'zer0bot.db'), join(app.getAppPath(), 'drizzle'));
  const secrets = createSecretStore(db, {
    // basic_text on Linux is plain obfuscation, so treat it as unavailable.
    isAvailable: () =>
      safeStorage.isEncryptionAvailable() &&
      (process.platform !== 'linux' || safeStorage.getSelectedStorageBackend() !== 'basic_text'),
    encrypt: (s) => safeStorage.encryptString(s),
    decrypt: (b) => safeStorage.decryptString(b),
  });

  const providers = createProviderService(db, secrets);

  registerIpc({
    'app:info': () => ({ name: APP_NAME, version: app.getVersion(), platform: process.platform }),
    'secrets:set': ({ providerId, secret }) => {
      providers.invalidate(providerId);
      return { masked: secrets.set(providerId, secret) };
    },
    'secrets:status': ({ providerId }) => ({ masked: secrets.masked(providerId) }),
    'secrets:delete': ({ providerId }) => {
      providers.invalidate(providerId);
      secrets.delete(providerId);
    },
    'providers:list': () => providers.list(),
    'providers:configure': (input) => providers.configure(input),
    'providers:addCustom': (input) => providers.addCustom(input),
    'providers:remove': ({ providerId }) => providers.remove(providerId),
    'providers:models': ({ providerId }) => providers.models(providerId),
    'providers:test': ({ providerId }) => providers.test(providerId),
    'providers:openKeyPage': ({ providerId }) => {
      const url = providers.list().find((p) => p.id === providerId)?.keyUrl;
      if (url) void shell.openExternal(url);
    },
    'chat:stream': ({ streamId, providerId, request }, e) => {
      void runStream(providers, streamId, [{ providerId, request }], e.sender);
    },
    'chat:stop': ({ streamId }) => stopStream(streamId),
  });

  buildMenu({ newWindow: createWindow });
  createWindow();
  app.on('activate', () => {
    if (BrowserWindow.getAllWindows().length === 0) createWindow();
  });
});

app.on('window-all-closed', () => {
  if (!isMac) app.quit();
});
