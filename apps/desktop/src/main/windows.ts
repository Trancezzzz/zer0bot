import { join } from 'node:path';
import { app, BrowserWindow, nativeTheme, screen, type BrowserWindowConstructorOptions } from 'electron';
import { APP_NAME, DEFAULT_APPEARANCE, PRESET_BACKGROUND, type Appearance, type IpcEvent, type IpcEvents } from '@zer0bot/core';
import { loadBounds, trackBounds } from './window-state';

const isMac = process.platform === 'darwin';
let appearance: () => Appearance = () => DEFAULT_APPEARANCE;
export const setAppearanceSource = (f: () => Appearance) => (appearance = f);
/** Window background + title-bar symbol colour for the current theme preset and mode. */
export const palette = () => {
  const dark = nativeTheme.shouldUseDarkColors;
  const bg = PRESET_BACKGROUND[appearance().preset] ?? PRESET_BACKGROUND.graphite;
  return dark ? { bg: bg.dark, symbols: '#DCDDDE' } : { bg: bg.light, symbols: '#222222' };
};
export const appIcon = () => join(app.getAppPath(), 'resources/icon.png');

const secure: BrowserWindowConstructorOptions['webPreferences'] = {
  preload: join(import.meta.dirname, '../preload/index.cjs'),
  contextIsolation: true,
  sandbox: true,
  nodeIntegration: false,
  webSecurity: true,
  spellcheck: true,
};

function load(win: BrowserWindow, view?: 'quick' | 'capture') {
  const devUrl = process.env['ELECTRON_RENDERER_URL'];
  if (!app.isPackaged && devUrl) void win.loadURL(view ? `${devUrl}#${view}` : devUrl);
  else void win.loadFile(join(import.meta.dirname, '../renderer/index.html'), view ? { hash: view } : undefined);
}

const mains = new Set<BrowserWindow>();
let quick: BrowserWindow | null = null;
let capture: BrowserWindow | null = null;
let quitting = false;
app.on('before-quit', () => (quitting = true));

export const mainWindows = () => [...mains].filter((w) => !w.isDestroyed());
export const isAppFocused = () => BrowserWindow.getFocusedWindow() !== null;

export function sendToMain<E extends IpcEvent>(event: E, payload: IpcEvents[E]) {
  const win = showMain();
  const send = () => win.webContents.send(event, payload);
  if (win.webContents.isLoading()) win.webContents.once('did-finish-load', send);
  else send();
}

export function broadcast<E extends IpcEvent>(event: E, payload: IpcEvents[E]) {
  for (const w of BrowserWindow.getAllWindows()) if (!w.isDestroyed()) w.webContents.send(event, payload);
}

export function createMainWindow(opts: { show: boolean; closeToTray: () => boolean }): BrowserWindow {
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
    icon: appIcon(),
    titleBarStyle: 'hidden',
    ...(isMac
      ? { trafficLightPosition: { x: 14, y: 14 } }
      : { titleBarOverlay: { color: '#00000000', symbolColor: palette().symbols, height: 40 } }),
    webPreferences: { ...secure, contextIsolation: true, sandbox: true, nodeIntegration: false, disableBlinkFeatures: 'Auxclick' },
  });
  mains.add(win);
  if (maximized) win.maximize();
  trackBounds(win);
  if (opts.show) win.once('ready-to-show', () => win.show());
  win.on('close', (e) => {
    // With "close to tray", the last window hides instead of quitting.
    if (!quitting && opts.closeToTray() && mainWindows().length === 1) {
      e.preventDefault();
      win.hide();
    }
  });
  win.on('closed', () => {
    mains.delete(win);
    // The hidden Quick Ask window keeps 'window-all-closed' from firing, so quit here.
    if (!mainWindows().length && !isMac) app.quit();
  });
  load(win);
  return win;
}

let makeMain: () => BrowserWindow = () => {
  throw new Error('main window factory not set');
};
export const setMainFactory = (f: () => BrowserWindow) => (makeMain = f);

export function showMain(): BrowserWindow {
  const win = mainWindows()[0] ?? makeMain();
  if (win.isMinimized()) win.restore();
  win.show();
  win.focus();
  return win;
}

/** Spotlight-style prompt window. Created hidden at startup so the hotkey opens it instantly. */
export function quickWindow(): BrowserWindow {
  if (quick && !quick.isDestroyed()) return quick;
  quick = new BrowserWindow({
    width: 680,
    height: 76,
    show: false,
    frame: false,
    transparent: true,
    resizable: false,
    movable: true,
    minimizable: false,
    maximizable: false,
    fullscreenable: false,
    skipTaskbar: true,
    alwaysOnTop: true,
    hasShadow: true,
    backgroundColor: '#00000000',
    webPreferences: { ...secure, contextIsolation: true, sandbox: true, nodeIntegration: false, disableBlinkFeatures: 'Auxclick' },
  });
  quick.setAlwaysOnTop(true, 'floating');
  quick.on('blur', () => {
    // Tests run on a live desktop where other apps take focus; they keep Quick Ask open.
    if (!quick?.webContents.isDevToolsOpened() && !process.env['ZER0BOT_E2E']) quick?.hide();
  });
  load(quick, 'quick');
  return quick;
}

export function showQuick(prefill?: IpcEvents['quick:prefill']) {
  const win = quickWindow();
  const { workArea } = screen.getDisplayNearestPoint(screen.getCursorScreenPoint());
  const [w] = win.getSize();
  win.setPosition(Math.round(workArea.x + (workArea.width - w!) / 2), Math.round(workArea.y + workArea.height * 0.22));
  const reveal = () => {
    win.show();
    win.focus();
    win.webContents.send('quick:shown', {});
    if (prefill) win.webContents.send('quick:prefill', prefill);
  };
  if (win.webContents.isLoading()) win.webContents.once('did-finish-load', reveal);
  else reveal();
}

export const toggleQuick = () => (quick?.isVisible() ? quick.hide() : showQuick());
export const hideQuick = () => quick?.hide();
export function resizeQuick(height: number) {
  if (!quick) return;
  const [w] = quick.getSize();
  quick.setSize(w!, height);
}

export function openCaptureOverlay(bounds: Electron.Rectangle): BrowserWindow {
  capture?.destroy();
  capture = new BrowserWindow({
    ...bounds,
    show: false,
    frame: false,
    resizable: false,
    movable: false,
    skipTaskbar: true,
    alwaysOnTop: true,
    enableLargerThanScreen: true,
    backgroundColor: '#000000',
    webPreferences: { ...secure, contextIsolation: true, sandbox: true, nodeIntegration: false, disableBlinkFeatures: 'Auxclick' },
  });
  capture.setAlwaysOnTop(true, 'screen-saver');
  capture.once('ready-to-show', () => {
    capture?.setBounds(bounds);
    capture?.show();
    capture?.focus();
  });
  capture.on('closed', () => (capture = null));
  load(capture, 'capture');
  return capture;
}

export const captureWindow = () => capture;
