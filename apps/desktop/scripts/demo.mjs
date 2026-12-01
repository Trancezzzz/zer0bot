// Opens zer0bot in demo mode: an isolated temporary profile connected to the scripted
// OpenAI-compatible server from the e2e suite, then hands the window to you. Replies are canned.
// Usage: pnpm --filter @zer0bot/desktop demo
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { _electron as electron } from '@playwright/test';
import { startMockOpenAI } from '../e2e/mock-openai.ts';

const appDir = join(import.meta.dirname, '..');
const mock = await startMockOpenAI();
const userData = mkdtempSync(join(tmpdir(), 'zer0bot-demo-'));

const app = await electron.launch({
  args: ['.'],
  cwd: appDir,
  env: { ...process.env, ZER0BOT_USER_DATA: userData },
  colorScheme: null,
  timeout: 30_000,
});
// The pre-warmed Quick Ask window can open first; wait for the main one.
let win = app.windows().find((p) => !p.url().endsWith('#quick'));
while (!win) {
  await app.waitForEvent('window');
  win = app.windows().find((p) => !p.url().endsWith('#quick'));
}

// Finish onboarding and connect the demo server, like a user would.
await win.getByRole('button', { name: 'Get started' }).click();
await win.getByRole('button', { name: 'Continue' }).click();
await win.getByRole('radio', { name: 'Dark' }).click();
await win.getByRole('button', { name: 'Start chatting' }).click();
// No starter bots ship: create the one the demo uses.
await win.getByRole('button', { name: 'Create a bot' }).click();
await win.getByLabel('Name').fill('Coder');
await win.getByLabel('Instructions (system prompt)').fill('You are Coder, a senior software engineer. Give working code first.');
await win.getByLabel('Pin to the top of the sidebar').check();
await win.getByRole('button', { name: 'Create bot' }).click();
await win.getByRole('button', { name: 'Connect a model' }).click();
await win.getByLabel('Name', { exact: true }).fill('Demo server');
await win.getByLabel('Base URL', { exact: true }).fill(mock.url);
await win.getByLabel(/Runs on this computer/).check();
await win.getByRole('button', { name: 'Add endpoint' }).click();
await win.getByText('Demo server', { exact: true }).waitFor();
await win.getByRole('button', { name: 'Close' }).click();
await win.getByRole('navigation', { name: 'Bots' }).getByRole('button', { name: 'Coder' }).click();

await app.evaluate(({ BrowserWindow }) => {
  const w = BrowserWindow.getAllWindows().find((x) => !x.webContents.getURL().includes('#'));
  w.setSize(1280, 820);
  w.center();
  w.show();
  w.setAlwaysOnTop(true); // bring it above other apps once, then release
  w.focus();
  w.setAlwaysOnTop(false);
});

console.log('zer0bot is open in demo mode (scripted replies). Close the window to exit.');
await new Promise((resolve) => app.on('close', resolve));
await mock.close();
rmSync(userData, { recursive: true, force: true });
console.log('Demo closed.');
