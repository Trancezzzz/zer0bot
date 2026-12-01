import { app } from 'electron';
import electronUpdater from 'electron-updater';

/**
 * Background updates from GitHub Releases (packaged builds only). electron-updater checks the
 * download's SHA-512 and, on Windows/macOS, the code signature before installing.
 */
export function startUpdater(onReady: (version: string) => void): { install: () => void } {
  const { autoUpdater } = electronUpdater;
  if (!app.isPackaged || process.env['ZER0BOT_E2E']) return { install: () => {} };
  autoUpdater.autoDownload = true;
  autoUpdater.autoInstallOnAppQuit = true;
  autoUpdater.on('update-downloaded', (info) => onReady(info.version));
  autoUpdater.on('error', (err) => console.warn('[update]', err.message));
  const check = () => void autoUpdater.checkForUpdates().catch(() => {});
  setTimeout(check, 10_000);
  setInterval(check, 6 * 60 * 60_000).unref();
  return { install: () => autoUpdater.quitAndInstall() };
}
