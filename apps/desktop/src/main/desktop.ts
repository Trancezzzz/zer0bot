import { join } from 'node:path';
import { app, clipboard, desktopCapturer, globalShortcut, Menu, nativeImage, Notification, screen, Tray, type NativeImage } from 'electron';
import { APP_NAME, DEFAULT_DESKTOP_SETTINGS, type DesktopSettings } from '@zer0bot/core';
import type { BotService } from './bot-service';
import type { LocalEngine } from './local/engine';
import { findDeepLink, parseDeepLink, PROTOCOL } from './deeplink';
import { captureWindow, isAppFocused, openCaptureOverlay, sendToMain, showMain, showQuick, toggleQuick } from './windows';

const isMac = process.platform === 'darwin';

export interface SettingsStore {
  get<K extends keyof DesktopSettings>(key: K): DesktopSettings[K];
  set<K extends keyof DesktopSettings>(key: K, value: DesktopSettings[K]): void;
}

export function createDesktop(settings: SettingsStore, bots: BotService, engine: LocalEngine) {
  let tray: Tray | null = null;
  let currentHotkey: string | null = null;
  let shot: { image: NativeImage; scale: number } | null = null;
  let onAuth: ((p: { code?: string; error?: string }) => void) | null = null;

  // --- Global hotkey ---------------------------------------------------------------------
  function registerHotkey(accelerator: string): boolean {
    if (currentHotkey) globalShortcut.unregister(currentHotkey);
    try {
      if (globalShortcut.register(accelerator, toggleQuick)) {
        currentHotkey = accelerator;
        return true;
      }
    } catch {
      /* invalid accelerator string */
    }
    // Put the previous hotkey back so Quick Ask never silently loses its shortcut.
    if (currentHotkey && currentHotkey !== accelerator) globalShortcut.register(currentHotkey, toggleQuick);
    return false;
  }

  // --- Screenshot to ask -----------------------------------------------------------------
  async function startCapture() {
    const display = screen.getDisplayNearestPoint(screen.getCursorScreenPoint());
    const size = { width: Math.round(display.size.width * display.scaleFactor), height: Math.round(display.size.height * display.scaleFactor) };
    const sources = await desktopCapturer.getSources({ types: ['screen'], thumbnailSize: size });
    const source = sources.find((s) => s.display_id === String(display.id)) ?? sources[0];
    if (!source || source.thumbnail.isEmpty()) {
      new Notification({ title: APP_NAME, body: 'Screen capture is unavailable. On macOS, allow zer0bot under Privacy & Security → Screen Recording.' }).show();
      return;
    }
    shot = { image: source.thumbnail, scale: source.thumbnail.getSize().width / display.bounds.width };
    openCaptureOverlay(display.bounds);
  }

  function captureSource() {
    if (!shot) throw new Error('No capture in progress');
    const { width, height } = shot.image.getSize();
    return { dataUrl: shot.image.toDataURL(), width, height };
  }

  function finishCapture(rect: { x: number; y: number; width: number; height: number } | null) {
    captureWindow()?.close();
    const current = shot;
    shot = null;
    if (!current || !rect) return;
    // The overlay reports CSS pixels; the screenshot is in physical pixels.
    const { width, height } = current.image.getSize();
    const x = Math.max(0, Math.round(rect.x * current.scale));
    const y = Math.max(0, Math.round(rect.y * current.scale));
    const crop = { x, y, width: Math.min(width - x, Math.round(rect.width * current.scale)), height: Math.min(height - y, Math.round(rect.height * current.scale)) };
    if (crop.width < 4 || crop.height < 4) return;
    const data = current.image.crop(crop).toPNG().toString('base64');
    const stamp = new Date().toISOString().slice(0, 19).replace(/[:T]/g, '-');
    showQuick({ image: { name: `screenshot-${stamp}.png`, mimeType: 'image/png', data } });
  }

  // --- Clipboard -------------------------------------------------------------------------
  async function askAboutClipboard() {
    // Electron 45+: async, W3C-style clipboard items.
    for (const item of await clipboard.read()) {
      const type = item.types.find((t) => t.startsWith('image/'));
      if (!type) continue;
      const blob = (await item.getType(type)) as Blob;
      const png = nativeImage.createFromBuffer(Buffer.from(await blob.arrayBuffer())).toPNG();
      if (png.length) return showQuick({ image: { name: 'clipboard.png', mimeType: 'image/png', data: png.toString('base64') } });
    }
    const text = (await clipboard.readText()).trim();
    showQuick(text ? { text: text.slice(0, 50_000) } : undefined);
  }

  // --- Tray ------------------------------------------------------------------------------
  function trayIcon() {
    const file = isMac ? 'trayTemplate.png' : 'tray.png';
    const img = nativeImage.createFromPath(join(app.getAppPath(), 'resources', file));
    if (isMac) img.setTemplateImage(true);
    return img;
  }

  function refreshTray() {
    if (!tray) return;
    const recent = bots.recent(5);
    const hotkey = currentHotkey ? ` (${currentHotkey})` : '';
    tray.setContextMenu(
      Menu.buildFromTemplate([
        { label: 'New chat', click: () => sendToMain('menu:command', { command: 'newChat' }) },
        { label: `Quick Ask${hotkey}`, click: () => showQuick() },
        { label: 'Ask about clipboard', click: () => void askAboutClipboard() },
        { label: 'Screenshot to ask…', click: () => void startCapture() },
        { type: 'separator' },
        {
          label: 'Recent chats',
          enabled: recent.length > 0,
          submenu: recent.map((c) => ({ label: `${c.botName}: ${c.title}`.slice(0, 60), click: () => sendToMain('navigate', { conversationId: c.id, botId: undefined }) })),
        },
        { type: 'separator' },
        ...(engine.status().loaded
          ? [{ label: `Unload local model (${engine.installed().find((m) => m.id === engine.status().loaded)?.name ?? 'model'})`, click: () => void engine.unload() }]
          : []),
        { label: `Show ${APP_NAME}`, click: showMain },
        { label: 'Launch at login', type: 'checkbox', checked: settings.get('launchAtLogin'), click: (i) => setLaunchAtLogin(i.checked) },
        { type: 'separator' },
        { label: 'Quit', role: 'quit' },
      ]),
    );
  }

  // --- Login items -----------------------------------------------------------------------
  function setLaunchAtLogin(on: boolean) {
    settings.set('launchAtLogin', on);
    if (app.isPackaged) app.setLoginItemSettings({ openAtLogin: on, args: ['--hidden'] });
    refreshTray();
  }

  // --- Deep links ------------------------------------------------------------------------
  function handleDeepLink(raw: string | undefined) {
    const link = raw ? parseDeepLink(raw) : null;
    if (!link) return false;
    if (link.kind === 'auth') {
      showMain();
      onAuth?.(link);
    } else if (link.kind === 'quick') showQuick(link.prompt ? { text: link.prompt } : undefined);
    else if (link.kind === 'chat') {
      const bot = bots.botOf(link.conversationId);
      if (bot) sendToMain('navigate', { botId: bot.id, conversationId: link.conversationId });
      else showMain();
    } else {
      const bot = link.bot ? bots.findBot(link.bot) : null;
      sendToMain('navigate', { botId: bot?.id, prompt: link.prompt });
    }
    return true;
  }

  // --- Notifications ---------------------------------------------------------------------
  function notifyReplyDone(info: { botName: string; botId: string; conversationId: string; text: string; error: string | null }) {
    if (!settings.get('notifications') || isAppFocused() || !Notification.isSupported()) return;
    const n = new Notification({
      title: info.error ? `${info.botName} hit a problem` : `${info.botName} replied`,
      body: (info.error ?? info.text).replace(/[`*_#>|]/g, '').replace(/\s+/g, ' ').slice(0, 180),
      silent: false,
    });
    n.on('click', () => sendToMain('navigate', { botId: info.botId, conversationId: info.conversationId }));
    n.show();
  }

  /** A plain notification (shown even while zer0bot is focused); clicking it brings the window up. */
  function notify(title: string, body: string) {
    if (!Notification.isSupported()) return;
    const n = new Notification({ title, body });
    n.on('click', () => showMain());
    n.show();
  }

  return {
    /** Where zer0bot://auth/callback links go (the account service). */
    onAuthLink(fn: (p: { code?: string; error?: string }) => void) {
      onAuth = fn;
    },
    init() {
      if (process.platform === 'win32') app.setAppUserModelId('com.zer0bot.app');
      if (process.defaultApp) app.setAsDefaultProtocolClient(PROTOCOL, process.execPath, [join(process.argv[1] ?? '.')]);
      else app.setAsDefaultProtocolClient(PROTOCOL);
      tray = new Tray(trayIcon());
      tray.setToolTip(APP_NAME);
      tray.on('click', () => (isMac ? undefined : showMain()));
      registerHotkey(settings.get('quickAskHotkey'));
      refreshTray();
      app.on('will-quit', () => globalShortcut.unregisterAll());
    },
    registerHotkey(accelerator: string) {
      const ok = registerHotkey(accelerator);
      if (ok) settings.set('quickAskHotkey', accelerator);
      refreshTray();
      return ok;
    },
    setLaunchAtLogin,
    refreshTray,
    handleDeepLink,
    findDeepLink,
    notifyReplyDone,
    notify,
    askAboutClipboard,
    startCapture,
    captureSource,
    finishCapture,
    defaults: DEFAULT_DESKTOP_SETTINGS,
  };
}

export type Desktop = ReturnType<typeof createDesktop>;
