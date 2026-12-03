import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { mainWindow } from './main-window';
import { _electron as electron, expect, test, type Locator, type Page } from '@playwright/test';
import { startMockOpenAI } from './mock-openai';
import AxeBuilder from '@axe-core/playwright';

const appDir = join(import.meta.dirname, '..');
const shotsDir = join(appDir, '../../docs/screenshots');


/** Types into a box and presses Enter once the text has landed (slow CI machines could send too early). */
async function send(box: Locator, text: string): Promise<void> {
  // shortcut: on slow CI machines a chat that just opened can still reset the box right after typing;
  // refill until the text stays put. If this keeps retrying, look for a real draft-reset race.
  await expect(async () => {
    if ((await box.inputValue()) !== text) await box.fill(text);
    await box.page().waitForTimeout(300);
    expect(await box.inputValue()).toBe(text);
  }).toPass({ timeout: 15_000 });
  await box.press('Enter');
  // Enter is ignored while the previous reply is still wrapping up; sent means the box cleared.
  // Commands that keep text (e.g. "/prompt …" opening a form) are fine: they change it.
  // Sending clears the box synchronously, so half a second is enough to tell; never re-press sooner (no double sends).
  for (let i = 0; i < 20; i++) {
    await box.page().waitForTimeout(500);
    if ((await box.inputValue()) !== text) return;
    await box.press('Enter');
  }
  throw new Error(`"${text}" was never sent`);
}
test('onboarding → custom endpoint → streaming chat → branching', async () => {
  // The opt-in sandbox step creates a real Linux distro/container, which takes a while the first time.
  if (process.env['ZER0BOT_SANDBOX_TEST']) test.setTimeout(600_000);
  const mock = await startMockOpenAI();
  const userData = mkdtempSync(join(tmpdir(), 'zer0bot-e2e-'));
  mkdirSync(shotsDir, { recursive: true });

  const app = await electron.launch({
    // Keep painting when another window covers this one (otherwise screenshots/video stall).
    args: ['--disable-features=CalculateNativeWinOcclusion', '--disable-backgrounding-occluded-windows', '--disable-renderer-backgrounding', '.'],
    cwd: appDir,
    env: { ...process.env, ZER0BOT_USER_DATA: userData, ZER0BOT_E2E: '1' },
    colorScheme: null, // don't emulate: the app's own theme setting decides
  });
  const win = await mainWindow(app);
  // Message checks are scoped to the conversation: chat titles and previews in the sidebar repeat the same text.
  const chatPane = win.locator('section[aria-label^="Chat with"]');
  /**
   * Waits for a reply to finish. "Stop is hidden" alone passes before a reply has even started, so
   * first wait until the model got the request (one carrying `text`, or any new one after `before`).
   */
  const replied = async (before: number, text?: string) => {
    await expect
      .poll(() => (mock.requests.slice(before) as { messages: { content: unknown }[] }[]).some((r) => !text || JSON.stringify(r.messages.at(-1)?.content).includes(text)), { timeout: 30_000 })
      .toBe(true);
    await expect(win.getByRole('button', { name: 'Stop (Esc)' })).toBeHidden({ timeout: 30_000 });
  };
  const ask = async (box: Locator, text: string) => {
    const before = mock.requests.length;
    await send(box, text);
    await replied(before, text);
  };
  win.on('pageerror', (e) => console.log('PAGEERROR', e.message));
  win.on('console', (m) => m.type() === 'error' && console.log('CONSOLE', m.text()));
  await app.evaluate(({ BrowserWindow }) => {
    const w = BrowserWindow.getAllWindows().find((x) => !x.webContents.getURL().includes('#'))!;
    w.unmaximize();
    w.setSize(1280, 800);
    w.center();
    // The window is visible on the developer's desktop: make it click-through at
    // the OS level so stray clicks can't interfere. Playwright drives it via CDP.
    for (const win of BrowserWindow.getAllWindows()) {
      win.setIgnoreMouseEvents(true);
    }
  });
  // Screenshots document the run; they never fail it (Windows may pause painting a background window).
  const shot = (name: string, page: Page = win) => page.screenshot({ path: join(shotsDir, `${name}.png`), timeout: 8000 }).catch(() => console.log(`(skipped screenshot ${name})`));

  try {
    // 1. Onboarding
    await expect(win.getByRole('button', { name: 'Get started' })).toBeVisible();
    await win.waitForTimeout(600);
    await shot('01-welcome');
    await win.getByRole('button', { name: 'Get started' }).click();
    await expect(win.getByRole('heading', { name: 'How do you want to run AI?' })).toBeVisible();
    await expect(win.getByText(/Download a model to run privately|running. You’re ready/)).toBeVisible({ timeout: 30_000 });
    await shot('02-how-to-run');
    await win.getByRole('button', { name: 'Continue' }).click();
    await win.getByRole('radio', { name: 'Dark' }).click();
    await shot('03-theme');
    await win.getByRole('button', { name: 'Start chatting' }).click();

    // 2. No starter bots: make the first one in the editor (instructions, a starter, response settings).
    await expect(win.getByRole('heading', { name: 'Make your first bot' })).toBeVisible();
    await shot('04a-first-bot');
    await win.getByRole('button', { name: 'Create a bot' }).click();
    await win.getByLabel('Name').fill('Coder');
    await win.getByLabel('Instructions (system prompt)').fill('You are Coder, a senior software engineer. Give working code first.');
    await win.getByRole('button', { name: 'Add a starter' }).click();
    await win.getByLabel('Starter 1', { exact: true }).fill('Review this code for bugs');
    await win.getByText('Model default').first().click(); // turn on a custom temperature
    await win.getByLabel('Pin to the top of the sidebar').check();
    await shot('04b-bot-editor');
    await win.getByRole('button', { name: 'Create bot' }).click();
    const sidebar = win.getByRole('navigation', { name: 'Sidebar' });
    await expect(sidebar.getByRole('button', { name: 'Coder' })).toBeVisible();
    // More bots for later steps (plain list rows, not pinned).
    await win.evaluate(async () => {
      const invoke = (window as unknown as { zer0bot: { invoke: (c: string, i: unknown) => Promise<unknown> } }).zer0bot.invoke;
      await invoke('bots:create', { name: 'Tutor', avatar: 'graduation-cap', color: '#3B82F6', systemPrompt: 'You are Tutor.' });
      await invoke('bots:create', { name: 'Analyst', avatar: 'chart-column', color: '#F97316', systemPrompt: 'You are Analyst.' });
    });
    await expect(sidebar.getByRole('button', { name: /Analyst/ })).toBeVisible();
    await expect(win.getByRole('button', { name: 'Connect a model' })).toBeVisible();
    await shot('04-sidebar-no-model');

    // 3. Add the scripted server as a custom endpoint
    await win.getByRole('button', { name: 'Connect a model' }).click();
    await win.getByLabel('Name', { exact: true }).fill('Demo server');
    await win.getByLabel('Base URL', { exact: true }).fill(mock.url);
    await win.getByLabel(/Runs on this computer/).check();
    await win.getByRole('button', { name: 'Add endpoint' }).click();
    await expect(win.getByText('Demo server', { exact: true })).toBeVisible();
    await shot('05-settings');
    // Cloud providers: grouped, searchable tiles; each opens a focused connect dialog.
    await win.getByLabel('Search providers').scrollIntoViewIfNeeded();
    await shot('05a-cloud-providers');
    await win.getByLabel('Search providers').fill('claude');
    await expect(win.getByRole('list', { name: 'Popular' }).getByRole('button')).toHaveCount(1);
    await win.getByLabel('Search providers').fill('');
    await win.getByRole('list', { name: 'Popular' }).getByRole('button', { name: /Anthropic/ }).click();
    await expect(win.getByRole('dialog', { name: 'Connect Anthropic' })).toBeVisible();
    await win.waitForTimeout(300); // let the dialog finish easing in
    await shot('05b-connect-provider');
    await win.getByRole('dialog', { name: 'Connect Anthropic' }).getByRole('button', { name: 'Done' }).click();
    await win.getByRole('button', { name: 'Close' }).click();

    // 4. Chat with Coder: streaming, code highlighting, table, math, diagram
    await sidebar.getByRole('button', { name: 'Coder' }).click();
    const composer = win.getByPlaceholder('Message Coder');
    await expect(composer).toBeVisible();
    // The bot's own conversation starter shows on the empty chat.
    await expect(win.getByRole('button', { name: 'Review this code for bugs' })).toBeVisible();
    await send(composer, 'Write a palindrome checker in TypeScript, with a few test cases.');
    await expect(win.getByRole('button', { name: 'Stop (Esc)' })).toBeVisible();
    await win.waitForTimeout(900);
    await shot('06-streaming');
    await expect(win.getByRole('button', { name: 'Stop (Esc)' })).toBeHidden({ timeout: 30_000 });
    await expect(win.locator('.shiki').first()).toBeVisible();
    await expect(win.locator('.katex').first()).toBeVisible();
    await expect(win.locator('.markdown svg[id^="m"]').first()).toBeVisible({ timeout: 15_000 });
    await expect(win.getByRole('cell', { name: 'racecar' })).toBeVisible();
    await win.waitForTimeout(300);
    await shot('07-reply');

    // The bot's instructions went to the model as the system prompt.
    const first = mock.requests[0] as { messages: { role: string; content: string }[] };
    expect(first.messages[0]).toMatchObject({ role: 'system' });
    expect(first.messages[0]!.content).toContain('You are Coder');

    // 5. Regenerate → a second version, then navigate back to the first
    const beforeRegen = mock.requests.length;
    await win.getByRole('button', { name: 'Regenerate' }).click();
    await replied(beforeRegen);
    await expect(win.getByText('Second take')).toBeVisible();
    await expect(win.getByRole('group', { name: 'Versions' }).getByText('2/2')).toBeVisible();
    await shot('08-regenerated-2of2');
    await win.getByRole('button', { name: 'Previous version' }).click();
    await expect(win.getByRole('group', { name: 'Versions' }).getByText('1/2')).toBeVisible();
    await expect(win.locator('.shiki').first()).toBeVisible();

    // 6. Model picker and history
    await win.getByTitle('Choose model (Ctrl+/)').click();
    await expect(win.getByRole('listbox', { name: 'Models' })).toBeVisible();
    await shot('09-model-picker');
    await win.keyboard.press('Escape');
    // Every chat is listed in the sidebar's history, grouped by date.
    await expect(win.getByRole('region', { name: 'History' }).getByRole('button', { name: /palindrome checker/ }).first()).toBeVisible();
    await shot('10-history');

    // 7. Chats with any bot land in the one history list.
    await sidebar.getByRole('button', { name: /Tutor/ }).click();
    await ask(win.getByPlaceholder('Message Tutor'), 'Explain recursion in one sentence.');
    await expect(win.getByRole('region', { name: 'History' }).getByRole('button', { name: /Explain recursion/ }).first()).toBeVisible();
    await shot('11-sidebar-previews');

    // 8. Attachments: a text document and an image travel to the model.
    const PNG = Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==', 'base64');
    await sidebar.getByRole('button', { name: /Analyst/ }).click();
    await win.locator('input[type=file]').setInputFiles([
      { name: 'q3-notes.md', mimeType: 'text/markdown', buffer: Buffer.from(['# Q3 notes', 'Revenue up 12%'].join('\n')) },
      { name: 'pixel.png', mimeType: 'image/png', buffer: PNG },
    ]);
    await expect(win.getByText('q3-notes.md')).toBeVisible();
    await expect(win.getByRole('button', { name: 'Remove pixel.png' })).toBeVisible();
    await ask(win.getByPlaceholder('Message Analyst'), 'Summarise these');
    await expect(win.getByRole('img', { name: 'pixel.png' })).toBeVisible();
    const sent = mock.requests.at(-1) as { messages: { role: string; content: string | { type: string; text?: string }[] }[] };
    const userContent = sent.messages.at(-1)!.content as { type: string; text?: string }[];
    expect(userContent.some((p) => p.type === 'image_url')).toBe(true);
    expect(userContent.some((p) => p.text?.includes('Revenue up 12%'))).toBe(true);
    await shot('12-attachments');

    // 9. Quick Ask: floating window, streamed answer, then "Open in full window".
    await app.evaluate(({ Menu }) => {
      const walk = (items: Electron.MenuItem[]): Electron.MenuItem | undefined =>
        items.map((i) => (i.label === 'Quick Ask' ? i : i.submenu ? walk(i.submenu.items) : undefined)).find(Boolean);
      walk(Menu.getApplicationMenu()!.items)!.click();
    });
    const quick = app.windows().find((p) => p.url().endsWith('#quick'))!;
    await expect(quick.getByLabel('Ask zer0bot')).toBeVisible();
    await send(quick.getByLabel('Ask zer0bot'), 'Hello from Quick Ask');
    await expect(quick.getByRole('button', { name: /Open in full window/ })).toBeVisible({ timeout: 30_000 });
    await expect(quick.getByRole('button', { name: 'Send' })).toBeVisible({ timeout: 30_000 });
    await shot('13-quick-ask', quick);
    await quick.getByRole('button', { name: /Open in full window/ }).click();
    await expect(chatPane.getByText('Hello from Quick Ask')).toBeVisible();
    // Quick Ask answers as the bot you last used in the main window.
    await expect(win.getByRole('button', { name: 'Edit bot' }).or(win.getByTitle('Edit bot'))).toContainText('Analyst');
    await shot('14-quick-to-main');

    // 10. Compare: two models answer side by side; continue with one of them.
    await win.getByRole('button', { name: /Compare models/ }).click();
    const picks = win.getByRole('group', { name: 'Models to compare' });
    await picks.getByRole('button', { name: 'zer0-demo', exact: true }).click();
    await picks.getByRole('button', { name: 'zer0-demo-2' }).click();
    await send(win.getByPlaceholder('Ask 2 models at once…'), 'Which approach is faster?');
    const columns = win.getByRole('button', { name: 'Continue with this answer' });
    await expect(columns).toHaveCount(2);
    await expect(columns.nth(0)).toBeEnabled({ timeout: 30_000 });
    await expect(columns.nth(1)).toBeEnabled({ timeout: 30_000 });
    await shot('15-compare');
    await columns.nth(1).click();
    await expect(win.getByRole('group', { name: 'Versions' }).last().getByText('2/2')).toBeVisible();

    // 11. Slash commands → saved prompt with {{variables}} → fill-in → composer.
    const box = win.locator('#composer'); // not getByRole('combobox'): an open dialog's selects match that too
    await box.fill('/');
    await expect(win.getByRole('listbox', { name: 'Suggestions' })).toBeVisible();
    await shot('16-slash-commands');
    await send(box, '/prompt summ');
    await win.getByLabel('length').fill('3');
    await win.getByLabel('audience').fill('busy executives');
    await win.getByLabel('text').fill('Quarterly numbers went up.');
    await shot('17-prompt-fill');
    await win.getByRole('button', { name: 'Insert into message' }).click();
    await expect(box).toHaveValue(/Summarise the following in 3 bullet points for busy executives/);

    // 12. @mention: this one message is answered by the Coder bot.
    await box.fill('@Cod');
    await win.getByRole('option', { name: /Coder/ }).click();
    await box.pressSequentially('review my loop');
    await expect(win.getByText('This message goes to')).toBeVisible();
    const beforeMention = mock.requests.length;
    await box.press('Enter');
    await replied(beforeMention, 'review my loop');
    const mentioned = mock.requests.at(-1) as { messages: { role: string; content: unknown }[] };
    expect(String(mentioned.messages[0]!.content)).toContain('You are Coder');
    expect(JSON.stringify(mentioned.messages.at(-1))).toContain('review my loop');

    // 13. Tools are always on: the model uses them by itself. The calculator and the sandboxed code
    // runner run without asking; the system prompt explains the available tools.
    // Scope to the conversation: an unpinned bot's sidebar row previews the same reply text.
    await send(box, 'please calculate 6 times 7');
    await expect(chatPane.getByText('The tool returned 42.')).toBeVisible({ timeout: 30_000 });
    await expect(win.getByText('Used').filter({ hasText: 'calculator' }).first()).toBeVisible();
    await send(box, 'please run code for 6 times 7');
    await expect(chatPane.getByText('The tool returned 42.').nth(1)).toBeVisible({ timeout: 30_000 });
    await win.getByText('Used').filter({ hasText: 'code_runner' }).first().click();
    await expect(win.locator('pre', { hasText: 'console.log(6 * 7)' })).toBeVisible();
    await shot('19-tool-cards');
    const guided = mock.requests.at(-1) as { messages: { role: string; content: string }[] };
    expect(guided.messages[0]!.content).toContain('You have tools and can use them yourself');
    expect(guided.messages[0]!.content).toContain('- date_time:');

    // 14. Knowledge: attach a folder to the bot; answers get matching excerpts and file citations.
    const kb = mkdtempSync(join(tmpdir(), 'zer0bot-e2e-kb-'));
    writeFileSync(join(kb, 'refunds.md'), ['# Refund policy', 'Customers can get a full refund within 30 days of purchase if the product is unused.'].join('\n'));
    writeFileSync(join(kb, 'shipping.md'), ['# Shipping', 'Orders ship within two business days.'].join('\n'));
    await app.evaluate(({ dialog }, dir) => {
      dialog.showOpenDialog = (async () => ({ canceled: false, filePaths: [dir] })) as typeof dialog.showOpenDialog;
    }, kb);
    await win.getByTitle('Edit bot').click();
    await win.getByRole('button', { name: 'Add folder…' }).click();
    await expect(win.getByText(/2 files · 2 passages/)).toBeVisible({ timeout: 30_000 });
    await shot('20-knowledge');
    await win.getByRole('dialog').getByRole('button', { name: 'Save', exact: true }).click();
    await ask(box, 'How long do I have to get a refund?');
    const withKnowledge = mock.requests.at(-1) as { messages: { role: string; content: string }[] };
    expect(withKnowledge.messages[0]!.content).toContain('[1] refunds.md, Refund policy');
    expect(withKnowledge.messages[0]!.content).toContain('30 days');
    await expect(chatPane.getByRole('button', { name: /^1\s*refunds\.md/ }).last()).toBeVisible();
    await shot('21-knowledge-citations');
    rmSync(kb, { recursive: true, force: true });

    // 15. Appearance & accessibility: Obsidian preset, compact density, keyboard sidebar resize, shortcuts.
    const clickMenu = (label: string) =>
      app.evaluate(({ Menu }, l) => {
        const walk = (items: Electron.MenuItem[]): Electron.MenuItem | undefined =>
          items.map((i) => (i.label === l ? i : i.submenu ? walk(i.submenu.items) : undefined)).find(Boolean);
        walk(Menu.getApplicationMenu()!.items)!.click();
      }, label);
    const rootData = (key: string) => win.evaluate((k) => document.documentElement.dataset[k], key);
    await clickMenu('Appearance…');
    await win.getByRole('radio', { name: /^Obsidian/ }).click();
    await expect.poll(() => rootData('preset')).toBe('obsidian');
    await win.getByRole('radio', { name: 'Compact' }).click();
    await expect.poll(() => rootData('density')).toBe('compact');
    await shot('22-appearance');
    await win.getByRole('button', { name: 'Close' }).click();
    const handle = win.getByRole('separator', { name: 'Resize sidebar' });
    await handle.focus();
    for (let i = 0; i < 4; i++) await handle.press('ArrowRight');
    await expect.poll(() => win.evaluate(() => getComputedStyle(document.documentElement).getPropertyValue('--z-sidebar-w').trim())).toBe('352px');
    await shot('23-obsidian-resized');
    await clickMenu('Keyboard Shortcuts');
    await expect(win.getByRole('dialog', { name: 'Keyboard shortcuts' })).toBeVisible();
    await shot('24-shortcuts');
    await win.getByRole('button', { name: 'Close' }).click();

    // 16. MCP: add a real stdio MCP server in Settings, then let the model call its tool (with approval).
    await clickMenu('Settings…');
    await win.getByRole('tab', { name: 'Tools' }).click();
    await win.getByRole('button', { name: 'Add MCP server' }).click();
    await win.getByLabel('Name', { exact: true }).fill('Adder');
    await win.getByLabel('Command', { exact: true }).fill(`node "${join(appDir, 'e2e/fixtures/mcp-add-server.mjs')}"`);
    await win.getByRole('button', { name: 'Add and connect' }).click();
    await expect(win.getByText('1 tools')).toBeVisible({ timeout: 30_000 });
    await shot('25-mcp');
    await win.getByRole('button', { name: 'Close' }).click();
    await send(box, 'please use mcp to add 2 and 40');
    await expect(win.getByRole('alertdialog', { name: /Allow add \(Adder\)/ })).toBeVisible({ timeout: 30_000 });
    await shot('18-tool-approval'); // MCP tools still ask first
    await win.getByRole('button', { name: 'Allow once' }).click();
    await expect(chatPane.getByText('The tool returned 42.').last()).toBeVisible({ timeout: 30_000 });

    // 17. Canvas: open generated HTML, live preview runs JS but has no network, edit a selection, see history + diff.
    await ask(box, 'make a page');
    await win.getByRole('button', { name: 'Open code in Canvas' }).last().click();
    const canvas = win.getByRole('complementary', { name: 'Canvas' });
    await expect(canvas.locator('textarea')).toHaveValue(/Static/);
    await canvas.getByRole('tab', { name: 'Preview' }).click();
    const preview = win.frameLocator('iframe[title="Live preview"]');
    await expect(preview.getByText('Rendered by JS')).toBeVisible({ timeout: 15_000 });
    await expect(preview.getByText('network blocked')).toBeVisible({ timeout: 15_000 });
    await shot('26-canvas-preview');
    await canvas.getByRole('tab', { name: 'Edit' }).click();
    const editor = canvas.locator('textarea');
    await editor.focus();
    await editor.press('ControlOrMeta+A');
    await canvas.getByLabel('Ask zer0bot to edit the selection').fill('make the heading say it was edited');
    await canvas.getByRole('button', { name: 'Edit selection' }).click();
    await expect(editor).toHaveValue(/EDITED BY ZER0BOT/, { timeout: 30_000 });
    await canvas.getByRole('tab', { name: 'History' }).click();
    await expect(canvas.getByText(/zer0bot: make the heading/)).toBeVisible();
    await canvas.getByRole('tab', { name: 'Changes' }).click();
    await expect(canvas.getByText('EDITED BY ZER0BOT')).toBeVisible();
    await shot('27-canvas-diff');
    await canvas.getByRole('button', { name: /Close canvas/ }).click();

    // 18. Memory (opt-in) and the Usage page.
    await clickMenu('Settings…');
    await win.getByRole('tab', { name: 'Memory' }).click();
    await win.getByRole('switch', { name: 'Use memory' }).check();
    await win.getByRole('button', { name: 'Close' }).click();
    await expect(win.getByRole('button', { name: 'Memory' })).toBeVisible();
    const beforeMemory = mock.requests.length;
    await send(box, 'Remember that I prefer Python.');
    await win.getByRole('alertdialog', { name: 'Save to memory?' }).getByRole('button', { name: 'Save' }).click();
    await expect(win.getByRole('alertdialog', { name: 'Save to memory?' })).toBeHidden();
    await replied(beforeMemory, 'Remember that I prefer Python.');
    await ask(box, 'What language should I use?');
    const withMemory = mock.requests.at(-1) as { messages: { role: string; content: string }[] };
    expect(withMemory.messages[0]!.content).toContain('- I prefer Python');
    await clickMenu('Settings…');
    await win.getByRole('tab', { name: 'Usage' }).click();
    await expect(win.getByText(/replies this month/)).toBeVisible();
    await expect(win.getByRole('img', { name: /Monthly (spend|tokens)/ })).toBeVisible();
    await shot('28-usage');
    await win.getByRole('button', { name: 'Close' }).click();

    // 19. Export this chat as a .zer0bot archive, import it back, and save a backup.
    const exportPath = join(userData, 'e2e-export.zer0bot');
    const backupPath = join(userData, 'e2e.zer0bot-backup');
    await app.evaluate(({ dialog }, p) => {
      dialog.showSaveDialog = (async (...args: unknown[]) => {
        const opts = args.at(-1) as { defaultPath?: string };
        return { canceled: false, filePath: opts.defaultPath?.endsWith('.zer0bot-backup') ? p.backup : p.exp };
      }) as typeof dialog.showSaveDialog;
      dialog.showOpenDialog = (async () => ({ canceled: false, filePaths: [p.exp] })) as typeof dialog.showOpenDialog;
    }, { exp: exportPath, backup: backupPath });
    await send(box, '/export');
    await expect.poll(() => existsSync(exportPath)).toBe(true);
    await clickMenu('Settings…');
    await win.getByRole('tab', { name: 'Data & backup' }).click();
    await win.getByRole('button', { name: 'Import…' }).click();
    await expect(win.getByText('Imported 1 chat.')).toBeVisible();
    await win.getByRole('button', { name: 'Save backup…' }).click();
    await expect(win.getByText('Backup saved (without API keys).')).toBeVisible();
    expect(existsSync(backupPath)).toBe(true);
    await shot('29-data');

    // 20. Local API server: other apps on this computer can use the connected models.
    await win.getByRole('tab', { name: 'General' }).click();
    await win.getByLabel('Port', { exact: true }).fill('48931');
    await win.getByLabel('Port', { exact: true }).blur();
    await win.getByText('Run the local API server').click();
    await expect(win.getByText('Running', { exact: true })).toBeVisible();
    const { token } = await win.evaluate(() => (window as unknown as { zer0bot: { invoke: (c: string) => Promise<{ token: string }> } }).zer0bot.invoke('localApi:get'));
    const headers = { authorization: `Bearer ${token}`, 'content-type': 'application/json' };
    const list = (await (await fetch('http://127.0.0.1:48931/v1/models', { headers })).json()) as { data: { id: string }[] };
    expect(list.data.length).toBeGreaterThan(0);
    const completion = (await (
      await fetch('http://127.0.0.1:48931/v1/chat/completions', { method: 'POST', headers, body: JSON.stringify({ model: list.data[0]!.id, messages: [{ role: 'user', content: 'hello from curl' }] }) })
    ).json()) as { choices: { message: { content: string } }[] };
    expect(completion.choices[0]!.message.content.length).toBeGreaterThan(0);
    await shot('30-local-api');

    // 21. App lock: enforced in main (IPC refused), wrong password rejected, right one unlocks.
    await win.getByLabel('New lock password').fill('hunter22');
    await win.getByRole('button', { name: 'Turn on' }).click();
    await expect(win.getByText(/Password saved/)).toBeVisible();
    await win.getByRole('button', { name: 'Close' }).click();
    await clickMenu('Lock zer0bot');
    await expect(win.getByRole('heading', { name: 'zer0bot is locked' })).toBeVisible();
    const invoke = (c: string) => win.evaluate((ch) => (window as unknown as { zer0bot: { invoke: (c: string) => Promise<unknown> } }).zer0bot.invoke(ch).then(() => 'ok', (e: Error) => e.message), c);
    expect(await invoke('bots:list')).toMatch(/locked/);
    await shot('31-locked');
    await win.getByLabel('Password').fill('wrong');
    await win.keyboard.press('Enter');
    await expect(win.getByRole('alert')).toHaveText('Wrong password.');
    await win.getByLabel('Password').fill('hunter22');
    await win.keyboard.press('Enter');
    await expect(win.getByRole('navigation', { name: 'Sidebar' })).toBeVisible();
    expect(await invoke('bots:list')).toBe('ok');
    await clickMenu('Settings…');
    await win.getByLabel('Current lock password').fill('hunter22');
    await win.getByRole('button', { name: 'Turn off' }).click();
    await expect(win.getByText('App lock turned off.')).toBeVisible();

    // 22. /image with a local Automatic1111-style server; the result can be saved and replies read aloud.
    await win.getByLabel('Automatic1111 address').fill(mock.url.replace(/\/v1$/, ''));
    await win.getByLabel('Automatic1111 address').blur();
    await expect(win.getByText('Saved.', { exact: true })).toBeVisible();
    await win.getByRole('button', { name: 'Close' }).click();
    await send(box, '/image a tiny red dot');
    await expect(win.getByRole('img', { name: /a tiny red dot/ })).toBeVisible({ timeout: 30_000 });
    await expect(win.getByRole('button', { name: 'Save image' })).toHaveCount(1);
    await expect(win.getByRole('button', { name: 'Read aloud' }).first()).toBeAttached();
    await expect(win.getByRole('button', { name: 'Voice input' })).toBeVisible();
    await shot('32-image');

    // 22b. Command palette (Ctrl+K) and Projects: search finds chats by message text across bots;
    // a project's instructions reach the model; archived chats leave the list but stay findable.
    await clickMenu('Search and Commands…');
    const palette = win.getByRole('dialog', { name: 'Command palette' });
    await palette.getByLabel('Search chats, bots, projects and actions').fill('recursion');
    await expect(palette.getByRole('option', { name: /Tutor/ }).first()).toBeVisible();
    await shot('35-palette');
    await palette.getByLabel('Search chats, bots, projects and actions').fill('new project');
    await win.keyboard.press('Enter');
    await win.getByLabel('Name').fill('Launch');
    await win.getByLabel('Shared instructions').fill('We ship on Friday.');
    await win.getByRole('button', { name: 'Create project' }).click();
    const projects = win.getByRole('region', { name: 'Projects' });
    await projects.getByRole('button', { name: 'New chat in Launch' }).click();
    await ask(box, 'what is the deadline?');
    const inProject = mock.requests.at(-1) as { messages: { role: string; content: string }[] };
    expect(inProject.messages[0]!.content).toContain('Project "Launch" instructions:\nWe ship on Friday.');
    await projects.getByRole('button', { name: /Launch/ }).first().click();
    await expect(projects.getByRole('button', { name: /what is the deadline/ })).toBeVisible();
    await shot('36-projects');

    // 23. Accessibility audit (axe, WCAG 2.2 A/AA): the chat view and every Settings tab.
    const audit = async (where: string) => {
      const { violations } = await new AxeBuilder({ page: win }).setLegacyMode(true).withTags(['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa', 'wcag22aa']).analyze();
      const bad = violations.filter((v) => v.impact === 'serious' || v.impact === 'critical');
      for (const v of bad) console.log(`AXE ${where}: ${v.id} (${v.impact}) ${v.help}\n  ${v.nodes.slice(0, 3).map((n) => n.target.join(' ')).join('\n  ')}`);
      return bad.length;
    };
    let problems = await audit('chat');
    await clickMenu('Settings…');
    for (const tab of ['General', 'Appearance', 'Providers', 'Local models', 'Tools', 'Memory', 'Usage', 'Data & backup']) {
      await win.getByRole('tab', { name: tab }).click();
      await win.waitForTimeout(400);
      problems += await audit(`settings/${tab}`);
    }
    await win.getByRole('button', { name: 'Close' }).click();
    expect(problems).toBe(0);

    // 24. (Opt-in: creates a real WSL distro / container.) The bot's own Linux sandbox: switch it on
    // with full access, run a command from the console, then let the model use it as a tool.
    if (process.env['ZER0BOT_SANDBOX_TEST']) {
      await win.getByTitle('Edit bot').click();
      // The Linux computer and full access are on by default for every bot.
      await win.getByRole('button', { name: 'Create now' }).click();
      await expect(win.getByText('Ready', { exact: true })).toBeVisible({ timeout: 300_000 });
      await win.getByRole('button', { name: 'Save', exact: true }).click();
      // The Computer panel: type a command yourself ("takeover"), then look at the files.
      await win.getByRole('button', { name: /^Computer/ }).click();
      const computer = win.getByRole('complementary', { name: /computer$/ });
      await computer.getByLabel('Sandbox command').fill('echo hi from $(whoami) | tee note.txt');
      await computer.getByRole('button', { name: 'Run command' }).click();
      await expect(computer.getByLabel('Sandbox output')).toContainText('hi from root', { timeout: 60_000 });
      await shot('33-sandbox');
      await computer.getByRole('tab', { name: 'files' }).click();
      await expect(computer.getByText('note.txt')).toBeVisible();
      await computer.getByRole('button', { name: 'Save note.txt to this computer' }).click();
      await expect.poll(() => (existsSync(exportPath) ? readFileSync(exportPath, 'utf8') : '')).toBe('hi from root\n');
      await computer.getByRole('tab', { name: 'activity' }).click();
      // The bot uses its box as a tool; the command shows up live in the panel, labelled as the bot's.
        await send(box, 'what Linux are you on? check in your sandbox');
      await expect(chatPane.getByText(/The tool returned exit code 0[\s\S]*Alpine Linux[\s\S]*root/)).toBeVisible({ timeout: 120_000 });
      await expect(computer.getByText('$ cat /etc/os-release | head -1 && whoami')).toBeVisible();
      await shot('34-sandbox-tool');
      }
  } finally {
    // Delete this run's sandbox even if a step failed (only this bot's, never other sandboxes).
    if (process.env['ZER0BOT_SANDBOX_TEST']) {
      const botId = await win.evaluate(() => localStorage.getItem('zer0bot.lastBot')).catch(() => null);
      if (botId) await win.evaluate((id) => (window as unknown as { zer0bot: { invoke: (c: string, i: unknown) => Promise<unknown> } }).zer0bot.invoke('sandbox:remove', { botId: id }), botId).catch((e: unknown) => console.log('sandbox cleanup failed', e));
    }
    await app.close();
    await mock.close();
    // Never let cleanup hide a test failure (WSL can hold a deleted sandbox's disk image briefly).
    try {
      rmSync(userData, { recursive: true, force: true, maxRetries: 20, retryDelay: 250 });
    } catch (e) {
      console.log('temp cleanup failed', e);
    }
  }
});
