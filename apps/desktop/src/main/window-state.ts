import { readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { app, screen, type BrowserWindow, type Rectangle } from 'electron';

const file = () => join(app.getPath('userData'), 'window-state.json');

/** Last saved bounds, if they are still on a connected display. */
export function loadBounds(): Partial<Rectangle> & { maximized?: boolean } {
  try {
    const s = JSON.parse(readFileSync(file(), 'utf8')) as Rectangle & { maximized?: boolean };
    const visible = screen.getAllDisplays().some(({ workArea: w }) =>
      s.x >= w.x && s.y >= w.y && s.x < w.x + w.width && s.y < w.y + w.height);
    return visible ? s : { width: s.width, height: s.height };
  } catch {
    return {};
  }
}

export function trackBounds(win: BrowserWindow): void {
  const save = () => {
    if (win.isDestroyed()) return;
    writeFileSync(file(), JSON.stringify({ ...win.getNormalBounds(), maximized: win.isMaximized() }));
  };
  win.on('close', save);
}
