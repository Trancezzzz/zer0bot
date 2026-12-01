import { mkdirSync, mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { mainWindow } from './main-window';
import { _electron as electron, expect, test } from '@playwright/test';

/**
 * Real local inference: downloads the smallest catalog model (~400 MB) through the app's own
 * model manager, then chats with it on this machine. Opt-in because of the download:
 *   ZER0BOT_E2E_LOCAL=1 pnpm --filter @zer0bot/desktop test:e2e
 */
test.skip(!process.env['ZER0BOT_E2E_LOCAL'], 'set ZER0BOT_E2E_LOCAL=1 to run (downloads ~400 MB)');
test.setTimeout(20 * 60_000);

const appDir = join(import.meta.dirname, '..');
const shotsDir = join(appDir, '../../docs/screenshots');

test('download a model in-app and chat with it locally', async () => {
  const userData = mkdtempSync(join(tmpdir(), 'zer0bot-local-'));
  mkdirSync(shotsDir, { recursive: true });
  const app = await electron.launch({
    args: ['--disable-features=CalculateNativeWinOcclusion', '--disable-backgrounding-occluded-windows', '--disable-renderer-backgrounding', '.'],
    cwd: appDir,
    env: { ...process.env, ZER0BOT_USER_DATA: userData, ZER0BOT_E2E: '1' },
    colorScheme: null,
  });
  const win = await mainWindow(app);
  await app.evaluate(({ BrowserWindow }) => {
    const w = BrowserWindow.getAllWindows().find((x) => !x.webContents.getURL().includes('#'))!;
    w.setSize(1280, 820);
    w.center();
  });
  const shot = (name: string) => win.screenshot({ path: join(shotsDir, `${name}.png`) });

  try {
    // Onboarding → "On this computer" → download the tiny model from the recommended list.
    await win.getByRole('button', { name: 'Get started' }).click();
    await win.getByRole('radio', { name: /On this computer/ }).click();
    await expect(win.getByLabel('This computer')).toBeVisible({ timeout: 60_000 });
    await shot('20-onboarding-local');

    // The tiny model may not be in the top picks; use Settings → Local models for a precise choice.
    await win.getByRole('button', { name: 'Continue' }).click();
    await win.getByRole('button', { name: 'Start chatting' }).click();
    // No starter bots ship: make one first.
    await win.getByRole('button', { name: 'Create a bot' }).click();
    await win.getByLabel('Name').fill('zer0bot');
    await win.getByRole('button', { name: 'Create bot' }).click();
    await win.getByRole('button', { name: 'Connect a model' }).click();
    await win.getByRole('tab', { name: 'Local models' }).click();
    const card = win.locator('article', { hasText: 'Qwen 2.5 0.5B Instruct' });
    await card.getByRole('button', { name: 'Download' }).click();
    await expect(win.getByRole('progressbar')).toBeVisible({ timeout: 60_000 });
    await win.waitForTimeout(2500);
    await shot('21-downloading');
    await expect(card.getByText('Installed')).toBeVisible({ timeout: 15 * 60_000 });
    await shot('22-installed');
    await win.getByRole('button', { name: 'Close' }).click();

    // Chat with it: the reply is generated on this machine by node-llama-cpp.
    const composer = win.getByPlaceholder('Message zer0bot');
    await expect(composer).toBeVisible({ timeout: 30_000 });
    await composer.fill('In one short sentence: what is the capital of France?');
    await composer.press('Enter');
    await expect(win.getByRole('button', { name: 'Stop (Esc)' })).toBeVisible();
    await expect(win.getByRole('button', { name: 'Stop (Esc)' })).toBeHidden({ timeout: 5 * 60_000 });
    const reply = win.locator('.z-assistant-bubble').last();
    await expect(reply).toContainText(/Paris/i, { timeout: 30_000 });
    await expect(win.getByText('Local', { exact: true })).toBeVisible();
    await shot('23-local-chat');
  } finally {
    await app.close();
    rmSync(userData, { recursive: true, force: true });
  }
});
