import { app, powerMonitor } from 'electron';
import electronUpdater from 'electron-updater';
import type { UpdateState } from '@zer0bot/core';

/** GitHub release notes arrive as HTML (or per-version entries); keep readable plain text. */
export function plainNotes(notes: unknown): string | null {
  const raw = Array.isArray(notes) ? notes.map((n: { note?: string | null }) => n.note ?? '').join('\n\n') : typeof notes === 'string' ? notes : '';
  const text = raw
    .replace(/<\/(p|li|h\d)>|<br\s*\/?>/gi, '\n')
    .replace(/<li>/gi, '- ')
    .replace(/<\/?(strong|b)>/gi, '**')
    .replace(/<[^>]+>/g, '')
    .replace(/&amp;/g, '&')
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>')
    .replace(/&quot;/g, '"')
    .replace(/&#39;/g, "'")
    .replace(/\n{3,}/g, '\n\n')
    .trim();
  return text ? text.slice(0, 4000) : null;
}

/**
 * Background updates from GitHub Releases (packaged builds only). electron-updater checks the
 * download's SHA-512 and, on Windows/macOS, the code signature before installing. Every state
 * change goes to the UI, which offers "Restart now" once the download is ready.
 */
export function startUpdater(
  onState: (s: UpdateState) => void,
  automatic: () => boolean = () => true,
  installOnQuit: () => boolean = () => true,
): { state: () => UpdateState; check: () => void; install: () => void; setInstallOnQuit: (on: boolean) => void } {
  let state: UpdateState = { status: 'idle', current: app.getVersion() };
  const set = (patch: Partial<UpdateState>) => {
    state = { ...state, ...patch, current: app.getVersion() };
    onState(state);
  };
  // Microsoft Store installs are updated by the Store itself.
  if (!app.isPackaged || process.env['ZER0BOT_E2E'] || process.windowsStore) {
    state = { status: 'unsupported', current: app.getVersion(), ...(process.windowsStore && { error: 'Updates come from the Microsoft Store.' }) };
    return { state: () => state, check: () => onState(state), install: () => {}, setInstallOnQuit: () => {} };
  }
  const { autoUpdater } = electronUpdater;
  autoUpdater.autoDownload = true;
  autoUpdater.autoInstallOnAppQuit = installOnQuit(); // "Later" then still updates on the next quit
  autoUpdater.on('checking-for-update', () => state.status !== 'ready' && set({ status: 'checking', error: undefined }));
  autoUpdater.on('update-not-available', () => set({ status: 'none', checkedAt: Date.now() }));
  autoUpdater.on('update-available', (i) => set({ status: 'downloading', version: i.version, notes: plainNotes(i.releaseNotes), percent: 0, checkedAt: Date.now() }));
  autoUpdater.on('download-progress', (p) => set({ status: 'downloading', percent: Math.round(p.percent) }));
  autoUpdater.on('update-downloaded', (i) => set({ status: 'ready', version: i.version, notes: plainNotes(i.releaseNotes) ?? state.notes, percent: 100 }));
  autoUpdater.on('error', (err) => {
    console.warn('[update]', err.message);
    if (state.status !== 'ready') set({ status: 'error', error: shortError(err.message) });
  });
  const check = () => {
    if (state.status === 'ready' || state.status === 'downloading') return onState(state);
    void autoUpdater.checkForUpdates().catch(() => {});
  };
  // Background checks respect "Check for updates automatically"; Help → Check for Updates always works.
  // Right after launch, then every hour; also on wake and when you come back to the app, at most
  // once every 2 minutes. Each check is two small requests to GitHub (release feed + latest.yml).
  const POLL = 60 * 60_000;
  const MIN_GAP = 2 * 60_000;
  let lastCheck = 0;
  const scheduled = (force = false) => {
    if (!automatic() || (!force && Date.now() - lastCheck < MIN_GAP)) return;
    lastCheck = Date.now();
    check();
  };
  setTimeout(() => scheduled(true), 2_000);
  setInterval(() => scheduled(true), POLL).unref();
  powerMonitor.on('resume', () => setTimeout(() => scheduled(true), 10_000)); // let the network come back
  app.on('browser-window-focus', () => scheduled());
  return {
    state: () => state,
    check,
    install: () => autoUpdater.quitAndInstall(false, true),
    setInstallOnQuit: (on) => void (autoUpdater.autoInstallOnAppQuit = on),
  };
}

/** Network errors are long and technical; the UI shows a short version. */
function shortError(message: string): string {
  if (/ENOTFOUND|ECONNREFUSED|ETIMEDOUT|net::ERR_/i.test(message)) return 'Couldn’t reach GitHub. Check your connection and try again.';
  return message.split('\n')[0]!.slice(0, 200);
}
