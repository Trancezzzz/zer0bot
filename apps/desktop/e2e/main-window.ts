import type { ElectronApplication, Page } from '@playwright/test';

/** The main window (not the pre-warmed Quick Ask or capture windows, which may open first). */
export async function mainWindow(app: ElectronApplication): Promise<Page> {
  for (;;) {
    const w = app.windows().find((p) => !/#(quick|capture)$/.test(p.url()));
    if (w) return w;
    await app.waitForEvent('window');
  }
}
