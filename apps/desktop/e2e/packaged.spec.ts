import { existsSync, mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { _electron as electron, expect, test } from '@playwright/test';
import { mainWindow } from './main-window';

// Smoke test for a packaged build: `pnpm dist:dir`, then ZER0BOT_E2E_PACKAGED=1 playwright test packaged.
const exe = {
  win32: 'dist/win-unpacked/zer0bot.exe',
  darwin: `dist/mac${process.arch === 'arm64' ? '-arm64' : ''}/zer0bot.app/Contents/MacOS/zer0bot`,
  linux: 'dist/linux-unpacked/zer0bot',
}[process.platform as 'win32' | 'darwin' | 'linux'];

test.skip(!process.env['ZER0BOT_E2E_PACKAGED'], 'set ZER0BOT_E2E_PACKAGED=1 after building with dist:dir');

test('packaged app launches, opens its database and is locked down', async () => {
  const executablePath = join(import.meta.dirname, '..', exe);
  expect(existsSync(executablePath)).toBe(true);
  const userData = mkdtempSync(join(tmpdir(), 'zer0bot-pkg-'));
  const started = Date.now();
  const app = await electron.launch({ executablePath, env: { ...process.env, ZER0BOT_USER_DATA: userData, ZER0BOT_E2E: '1' } });
  try {
    const win = await mainWindow(app);
    await expect(win.getByRole('button', { name: 'Get started' })).toBeVisible({ timeout: 30_000 });
    console.log(`first window ready in ${Date.now() - started} ms`);
    // Native modules (better-sqlite3 + sqlite-vec from app.asar.unpacked) loaded: the DB answers.
    const bots = await win.evaluate(() => (window as unknown as { zer0bot: { invoke: (c: string) => Promise<unknown[]> } }).zer0bot.invoke('bots:list'));
    expect(bots.length).toBeGreaterThan(0);
    // Idle private memory across all processes, before any local model library loads (spec: under 300 MB without a loaded local model).
    await win.waitForTimeout(5000);
    const mb = await app.evaluate(({ app: a }) => a.getAppMetrics().reduce((n, m) => n + (m.memory.privateBytes ?? m.memory.workingSetSize), 0) / 1024);
    console.log(`idle memory ${mb.toFixed(0)} MB`);
    console.log(JSON.stringify(await app.evaluate(({ app: a, BrowserWindow: B }) => a.getAppMetrics().map((m) => ({ type: m.type, mb: Math.round(m.memory.workingSetSize / 1024), private: Math.round((m.memory.privateBytes ?? 0) / 1024), url: B.getAllWindows().find((w) => w.webContents.getOSProcessId() === m.pid)?.webContents.getURL().split('#')[1] ?? '' })))));
    expect(mb).toBeLessThan(300);
    // node-llama-cpp (unpacked, with its prebuilt GPU binaries) loads and detects hardware.
    const hw = await win.evaluate(() => (window as unknown as { zer0bot: { invoke: (c: string) => Promise<{ ramBytes?: number; totalRam?: number }> } }).zer0bot.invoke('engine:hardware'));
    console.log('hardware', JSON.stringify(hw));
    expect(hw).toBeTruthy();
    // Renderer is sandboxed: no Node globals.
    expect(await win.evaluate(() => typeof (globalThis as { require?: unknown }).require)).toBe('undefined');
    expect(await app.evaluate(({ app: a }) => a.isPackaged)).toBe(true);
  } finally {
    await app.close();
    rmSync(userData, { recursive: true, force: true });
  }
});
