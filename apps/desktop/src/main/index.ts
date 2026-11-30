import { join } from 'node:path';
import { writeFile } from 'node:fs/promises';
import { app, BrowserWindow, dialog, nativeTheme, safeStorage, session, shell } from 'electron';
import { APP_NAME, type IpcEvent, type IpcEvents, type ModelGroup, type ThemeSetting } from '@zer0bot/core';
import { createBotService } from './bot-service';
import { openDatabase } from './db';
import { registerIpc } from './ipc';
import { buildMenu } from './menu';
import { settings as settingsTable } from './db/schema';
import { eq } from 'drizzle-orm';
import { runStream, stopStream } from './chat-stream';
import { createProviderService } from './providers-service';
import { createSecretStore } from './secrets';
import { loadBounds, trackBounds } from './window-state';

app.setName(APP_NAME);
// Isolated profile for e2e tests and demos, so they never touch the user's real data.
if (process.env['ZER0BOT_USER_DATA']) app.setPath('userData', process.env['ZER0BOT_USER_DATA']);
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
  const bots = createBotService(db, providers);
  bots.seed();
  const getSetting = (key: string) => db.select().from(settingsTable).where(eq(settingsTable.key, key)).get()?.value ?? null;
  nativeTheme.themeSource = (getSetting('theme') as ThemeSetting | null) ?? 'system';
  const broadcast = <E extends IpcEvent>(event: E, payload: IpcEvents[E]) => {
    for (const w of BrowserWindow.getAllWindows()) w.webContents.send(event, payload);
  };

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

    'bots:list': () => bots.list(),
    'bots:create': (input) => bots.create(input),
    'bots:update': (input) => bots.update(input),
    'bots:delete': ({ id }) => bots.delete(id),
    'bots:open': ({ id, fresh }) => bots.open(id, fresh),
    'conversations:messages': ({ conversationId }) => bots.messages(conversationId),
    'conversations:clear': ({ conversationId }) => bots.clear(conversationId),
    'conversations:list': ({ botId }) => bots.conversations(botId),
    'conversations:rename': ({ conversationId, title }) => bots.renameConversation(conversationId, title),
    'conversations:pin': ({ conversationId, pinned }) => bots.pinConversation(conversationId, pinned),
    'conversations:delete': ({ conversationId }) => bots.deleteConversation(conversationId),
    'conversations:switchBranch': ({ conversationId, messageId }) => bots.switchBranch(conversationId, messageId),

    'files:saveText': async ({ defaultName, content }, e) => {
      const win = BrowserWindow.fromWebContents(e.sender);
      const opts = { defaultPath: defaultName.replace(/[\\/:*?"<>|]/g, '_') };
      const res = win ? await dialog.showSaveDialog(win, opts) : await dialog.showSaveDialog(opts);
      if (res.canceled || !res.filePath) return { saved: false };
      await writeFile(res.filePath, content, 'utf8');
      return { saved: true };
    },
    'local:detect': async () => {
      const local = providers.list().filter((p) => p.local && !p.custom);
      const results = await Promise.all(local.map(async (p) => ((await providers.test(p.id)).ok ? p.id : null)));
      return { running: results.filter((id): id is string => id !== null) };
    },

    'models:all': async () =>
      Promise.all(
        providers.configured().map(async (p): Promise<ModelGroup> => {
          const base = { providerId: p.id, providerName: p.displayName, local: p.local };
          try {
            const models = await providers.models(p.id);
            return { ...base, models: models.map((m) => ({ id: m.id, displayName: m.displayName, contextWindow: m.contextWindow, pricing: m.pricing, ...m.capabilities })) };
          } catch (err) {
            return { ...base, models: [], error: err instanceof Error ? err.message : String(err) };
          }
        }),
      ),
    'settings:get': ({ key }) => getSetting(key),
    'settings:set': ({ key, value }) => {
      if (key === 'theme') nativeTheme.themeSource = value;
      db.insert(settingsTable).values({ key, value }).onConflictDoUpdate({ target: settingsTable.key, set: { value } }).run();
    },

    'chat:send': async (input, e) => {
      const prep = await bots.prepareSend(input);
      const streamId = crypto.randomUUID();
      broadcast('data:changed', { scope: 'bots' });
      void prep
        .run((onChunk) => runStream(providers, streamId, [{ providerId: prep.providerId, request: prep.request }], e.sender, onChunk, input.conversationId))
        .finally(() => broadcast('data:changed', { scope: 'bots' }));
      return { streamId, userMessageId: prep.userMessageId, assistantMessageId: prep.assistantMessageId, model: prep.model };
    },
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
