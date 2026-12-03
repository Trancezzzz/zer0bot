import { join } from 'node:path';
import { readFile, writeFile } from 'node:fs/promises';
import { readFileSync, rmSync, writeFileSync } from 'node:fs';
import { app, BrowserWindow, type IpcMainInvokeEvent, dialog, nativeTheme, powerMonitor, protocol, safeStorage, session, shell, systemPreferences } from 'electron';
import { eq } from 'drizzle-orm';
import { APP_NAME, HOUSE_STYLE, appearanceSchema, botInputSchema, canvasRunner, DEFAULT_APPEARANCE, DEFAULT_DESKTOP_SETTINGS, type Appearance, type DesktopSettings, type ModelGroup, type StoredMessage, type ThemeSetting } from '@zer0bot/core';
import { createAttachmentStore } from './attachments';
import { createBotService } from './bot-service';
import { runStream, stopStream } from './chat-stream';
import { openDatabase } from './db';
import { credentials as credentialsTable, settings as settingsTable } from './db/schema';
import { findDeepLink } from './deeplink';
import { createDesktop, type SettingsStore } from './desktop';
import { extractText } from './extract';
import { registerIpc } from './ipc';
import { buildMenu } from './menu';
import { BUILTIN_ID, createLocalEngine } from './local/engine';
import { createProviderService } from './providers-service';
import { ollama } from '@zer0bot/providers';
import { OAUTH_PROVIDERS, runOAuth } from './oauth';
import { createPromptService } from './prompt-service';
import { createCanvasService } from './canvas-service';
import { budgetAlert, createMemory, usageSummary } from './memory-usage';
import { createMcp } from './mcp';
import type { McpServerConfig, ScheduledTask } from '@zer0bot/core';
import { respondToApproval, runAgentTurn } from './agent';
import { codeRunner } from './code-runner';
import { AUTO_TRUSTED_TOOLS, createToolHost, DEFAULT_TOOL_SETTINGS, type ToolSettings } from './tool-host';
import { createExtractPool } from './extract-pool';
import { createKnowledge, knowledgeContext, type Knowledge } from './knowledge';
import { fileURLToPath } from 'node:url';
import { cleanSearchQuery, geocode, RESEARCH_GUIDE, safeToolName, wantsFreshInfo, toolGuide, toolInstructions, type Tool, type UserPlace } from '@zer0bot/tools';
import { lookupModel } from '@zer0bot/providers';
import { createSecretStore } from './secrets';
import { createLocalApi } from './local-api';
import { cliStatus, installCli, refreshLauncher, syncCliCopy } from './cli-install';
import { createAppLock } from './app-lock';
import { copyUploads, createSandboxes } from './sandbox';
import { createAccount } from './account';
import { SUPABASE_PUBLISHABLE_KEY, SUPABASE_URL } from './account-config';
import { createSearchEngine, SEARCH_URL } from './search-engine';
import { createMedia } from './media';
import { startUpdater } from './updater';
import { crashIssueUrl, redact, startLogging } from './logs';
import { release } from 'node:os';
import { copyFile } from 'node:fs/promises';
import { randomBytes } from 'node:crypto';
import { applyPendingRestore, chatFile, createBackup, decrypt, encrypt, insertChats, isEncrypted, packChat, parseImport, stageRestore } from './data-io';
import {
  broadcast, createMainWindow, hideQuick, mainWindows, palette, quickWindow, resizeQuick, sendToMain, setAppearanceSource, setMainFactory, showMain,
} from './windows';
import { dueTasks } from './tasks';
import { desktopTools } from './desktop-tools';

app.setName(APP_NAME);
// Isolated profile for e2e tests and demos, so they never touch the user's real data.
if (process.env['ZER0BOT_USER_DATA']) app.setPath('userData', process.env['ZER0BOT_USER_DATA']);
app.enableSandbox();
protocol.registerSchemesAsPrivileged([
  { scheme: 'zfile', privileges: { standard: true, secure: true } },
  // Canvas live previews: opaque-origin documents with their own strict CSP (no network).
  { scheme: 'zpreview', privileges: { standard: true, secure: true } },
]);

const isMac = process.platform === 'darwin';
if (!app.requestSingleInstanceLock()) app.quit();
let engineRef: { dispose(): Promise<void> } | null = null;
const disposers: (() => void)[] = [];

/** Locks down every webContents: no navigation, no popups, no webviews. Links go to the OS browser. */
app.on('web-contents-created', (_e, contents) => {
  contents.on('will-navigate', (e) => e.preventDefault());
  contents.on('will-attach-webview', (e) => e.preventDefault());
  contents.setWindowOpenHandler(({ url }) => {
    if (/^https?:\/\//i.test(url)) void shell.openExternal(url);
    return { action: 'deny' };
  });
});

// Deep links that arrive before the app is ready (macOS) are queued.
let pendingLink: string | undefined = findDeepLink(process.argv);
app.on('open-url', (e, url) => {
  e.preventDefault();
  pendingLink = url;
});

// macOS: files opened before ready.
const pendingFiles: string[] = [];
app.on('open-file', (e, path) => {
  e.preventDefault();
  if (!app.isReady()) pendingFiles.push(path);
});

void app.whenReady().then(() => {
  nativeTheme.on('updated', () => {
    if (isMac) return;
    for (const w of mainWindows()) w.setTitleBarOverlay({ color: '#00000000', symbolColor: palette().symbols });
  });
  // Only the microphone (audio only, for voice input) from our own pages; everything else is denied.
  session.defaultSession.setPermissionRequestHandler((wc, perm, cb, details) => {
    const own = wc.getURL().startsWith('file://') || (!!process.env['ELECTRON_RENDERER_URL'] && wc.getURL().startsWith(process.env['ELECTRON_RENDERER_URL']));
    const audioOnly = 'mediaTypes' in details && !!details.mediaTypes?.length && details.mediaTypes.every((t) => t === 'audio');
    cb(perm === 'media' && own && audioOnly);
  });

  const userData = app.getPath('userData');
  const log = startLogging(join(userData, 'logs'));
  const restoredKeys = applyPendingRestore(userData);
  const db = openDatabase(join(userData, 'zer0bot.db'), join(app.getAppPath(), 'drizzle'));
  const secrets = createSecretStore(db, {
    // basic_text on Linux is plain obfuscation, so treat it as unavailable.
    isAvailable: () =>
      safeStorage.isEncryptionAvailable() && (process.platform !== 'linux' || safeStorage.getSelectedStorageBackend() !== 'basic_text'),
    encrypt: (s) => safeStorage.encryptString(s),
    decrypt: (b) => safeStorage.decryptString(b),
  });
  for (const [pid, key] of Object.entries(restoredKeys ?? {})) {
    try {
      secrets.set(pid, key);
    } catch {
      /* no OS secret storage: the user re-enters keys */
    }
  }
  const attachments = createAttachmentStore(join(userData, 'attachments'));
  session.defaultSession.protocol.handle('zfile', (req) => attachments.serve(req.url));
  // Canvas previews: kept in memory, newest 20 only.
  const previews = new Map<string, string>();
  const PREVIEW_CSP = "default-src 'none'; script-src 'unsafe-inline'; style-src 'unsafe-inline'; img-src data: blob:; font-src data:; media-src data: blob:";
  session.defaultSession.protocol.handle('zpreview', (req) => {
    const html = previews.get(new URL(req.url).hostname);
    if (html === undefined) return new Response('Preview expired', { status: 404 });
    return new Response(html, { headers: { 'content-type': 'text/html; charset=utf-8', 'content-security-policy': PREVIEW_CSP, 'x-content-type-options': 'nosniff' } });
  });

  // The built-in engine; its status (downloads, loaded model) is pushed to every window.
  let installedKey = '';
  const engine = createLocalEngine(join(userData, 'models'), (status) => {
    broadcast('engine:changed', status);
    const key = engine?.installed().map((m) => m.id).join(',') ?? '';
    if (key !== installedKey) {
      installedKey = key;
      providers.invalidate(BUILTIN_ID);
      broadcast('data:changed', { scope: 'providers' });
    }
    desktop?.refreshTray();
  });
  const providers = createProviderService(db, secrets, [engine.provider]);
  engineRef = engine;
  const bots = createBotService(db, providers, attachments);
  bots.tidy();
  bots.purgePrivate(); // left over from a crash
  const canvas = createCanvasService(db);
  const memory = createMemory(db);
  const sandboxOf = (botId: string | undefined) => (botId ? bots.list().find((b) => b.id === botId)?.sandbox : undefined);
  // Private chats never read or write memory.
  const memoryOn = (perChat: boolean | undefined, conversationId?: string) =>
    getSetting('memoryEnabled') === true && perChat !== false && !(conversationId && bots.isPrivate(conversationId));
  const promptLib = createPromptService(db);
  promptLib.seed();

  const getSetting = (key: string): unknown => db.select().from(settingsTable).where(eq(settingsTable.key, key)).get()?.value ?? null;
  const setSetting = (key: string, value: unknown) =>
    db.insert(settingsTable).values({ key, value }).onConflictDoUpdate({ target: settingsTable.key, set: { value } }).run();
  // Once: every bot gets its Linux computer with full access (isolated: no drive mounts or Windows interop).
  if (!getSetting('sandboxEverywhere')) {
    db.sqlite.prepare(`UPDATE personas SET params = json_set(coalesce(params, '{}'), '$.sandbox', json('{"enabled":true,"fullAccess":true}'))`).run();
    setSetting('sandboxEverywhere', true);
  }
  const apiToken = (): string => {
    let t = getSetting('localApiToken') as string | null;
    if (typeof t !== 'string' || t.length < 20) setSetting('localApiToken', (t = `zb-${randomBytes(24).toString('base64url')}`));
    return t;
  };
  // Locking zer0bot pauses its API too (lock is created below; this only runs per request).
  const localApi = createLocalApi({ providers, db, token: apiToken, locked: () => lock.isLocked() });
  const apiStatus = () => ({ enabled: getSetting('localApiEnabled') === true, port: (getSetting('localApiPort') as number | null) ?? 4891, token: apiToken(), running: localApi.status().running, error: localApi.status().error });
  /**
   * The `zer0` CLI finds the Local API through cli.json in this app's data folder (user-only
   * permissions). It only exists while the server is on; the token works on 127.0.0.1 only.
   */
  const syncCliConfig = () => {
    const file = join(userData, 'cli.json');
    const s = apiStatus();
    if (s.enabled) writeFileSync(file, JSON.stringify({ baseUrl: `http://127.0.0.1:${s.port}/v1`, token: s.token, defaultModel: getSetting('defaultModel') ?? null }, null, 2), { mode: 0o600 });
    else rmSync(file, { force: true });
  };
  if (apiStatus().enabled) void localApi.start(apiStatus().port);
  syncCliConfig();
  // The `zer0` command runs one user-owned copy; this app upgrades it with its bundled one (never downgrades).
  const bundledCli = () => (app.isPackaged ? join(process.resourcesPath, 'cli', 'zer0.mjs') : join(app.getAppPath(), '../../packages/cli/dist/zer0.mjs'));
  if (app.isPackaged) {
    try {
      if (refreshLauncher(process.execPath, syncCliCopy(bundledCli()))) console.log('[cli] zer0 command updated');
    } catch (err) {
      console.warn('[cli] could not refresh the zer0 launcher', err);
    }
  }
  disposers.push(() => void localApi.stop());
  const updater = startUpdater((s) => broadcast('update:state', s), () => getSetting('autoUpdate') !== false, () => getSetting('installOnQuit') !== false);
  // Activity streams to every window so the Computer panel can show commands as they run.
  const sandboxes = createSandboxes(join(userData, 'sandboxes'), (botId, entry) => broadcast('sandbox:activity', { botId, entry }));
  disposers.push(() => void sandboxes.stopAll());
  /** After a reply: refresh windows, and warn once when spend passes 80% / 100% of the monthly budget. */
  const afterReply = () => {
    changed();
    const s = usageSummary(db, (getSetting('monthlyBudget') as number | null) ?? null);
    const alert = budgetAlert(s.month.costUsd, s.budget, s.month.key, (getSetting('budgetWarned') as string | null) ?? null);
    if (!alert) return;
    setSetting('budgetWarned', alert.key);
    desktop.notify('Monthly budget', alert.text);
  };
  /**
   * Sets up a bot's Linux computer in the background (download + import take a minute the first time),
   * one at a time, so the first chat that needs it doesn't wait. Only creates missing ones; never starts
   * existing ones (that happens on first use).
   */
  let prepQueue = Promise.resolve();
  const prepareSandbox = (botId: string) => {
    if (process.env['ZER0BOT_E2E'] && !process.env['ZER0BOT_SANDBOX_TEST']) return;
    prepQueue = prepQueue.then(async () => {
      if (!sandboxOf(botId)?.enabled || !(await sandboxes.available())) return;
      if (!(await sandboxes.status(botId)).exists) await sandboxes.ensure(botId);
    }).catch((err: unknown) => console.warn('[sandbox] background setup failed', err));
  };
  setTimeout(() => bots.list().forEach((b) => b.sandbox?.enabled && prepareSandbox(b.id)), 15_000).unref();
  // Crash reports are opt-in and never automatic: after a crash, offer a prefilled GitHub issue the user reviews.
  app.on('render-process-gone', (_e, _wc, d) => d.reason !== 'clean-exit' && d.reason !== 'killed' && log.markCrash(`A window stopped: ${d.reason} (exit code ${d.exitCode})`));
  app.on('child-process-gone', (_e, d) => (d.reason === 'crashed' || d.reason === 'oom') && log.markCrash(`The ${d.type} process stopped: ${d.reason} (exit code ${d.exitCode})`));
  const lastCrash = log.takeCrash();
  if (lastCrash && getSetting('crashReports') === true) {
    setTimeout(() => {
      void dialog
        .showMessageBox({ type: 'warning', title: 'zer0bot', message: 'zer0bot closed unexpectedly last time.', detail: 'Report it on GitHub? You’ll see the report first. It has the version, your OS and the error, never your chats or keys.', buttons: ['Report…', 'Not now'], defaultId: 0, cancelId: 1 })
        .then((r) => r.response === 0 && void shell.openExternal(crashIssueUrl(app.getVersion(), `${process.platform} ${release()} ${process.arch}`, lastCrash)));
    }, 3000).unref();
  }
  const media = createMedia(providers, () => (getSetting('a1111Url') as string | null) ?? 'http://127.0.0.1:7860');
  const lock = createAppLock({ get: () => getSetting('appLock'), set: (v) => setSetting('appLock', v) });
  const reloadAll = () => BrowserWindow.getAllWindows().forEach((w) => w.webContents.reload());
  const lockNow = () => {
    if (!lock.enabled() || lock.isLocked()) return;
    lock.lock();
    reloadAll();
  };
  const desktopSettings: SettingsStore = {
    get: (key) => (getSetting(key) ?? DEFAULT_DESKTOP_SETTINGS[key]) as never,
    set: (key, value) => setSetting(key, value),
  };
  const desktopAll = (): DesktopSettings =>
    Object.fromEntries(Object.keys(DEFAULT_DESKTOP_SETTINGS).map((k) => [k, desktopSettings.get(k as keyof DesktopSettings)])) as unknown as DesktopSettings;
  nativeTheme.themeSource = (getSetting('theme') as ThemeSetting | null) ?? 'system';
  session.defaultSession.setSpellCheckerEnabled(getSetting('spellcheck') !== false);

  // Appearance: theme preset, accent, fonts, density, scale. Saved values are re-validated so a
  // bad row can never break the UI.
  const appearance = (): Appearance => {
    const parsed = appearanceSchema.safeParse({ ...DEFAULT_APPEARANCE, ...((getSetting('appearance') as Partial<Appearance> | null) ?? {}) });
    return parsed.success ? parsed.data : DEFAULT_APPEARANCE;
  };
  setAppearanceSource(appearance);
  const applyAppearance = () => {
    const a = appearance();
    for (const w of BrowserWindow.getAllWindows()) {
      if (w.isDestroyed() || w.webContents.getURL().includes('#capture')) continue;
      w.webContents.setZoomFactor(a.scale);
      if (!w.webContents.getURL().includes('#quick')) w.setBackgroundColor(palette().bg);
    }
    broadcast('appearance:changed', a);
  };
  // Once: replies switch to the plain transcript (no cards), the new default. Bubbles stay one click away in Appearance.
  if (!getSetting('plainMessagesDefault')) {
    setSetting('appearance', { ...appearance(), messageStyle: 'plain' });
    setSetting('plainMessagesDefault', true);
  }
  const setAppearance = (patch: Partial<Appearance>) => {
    setSetting('appearance', { ...appearance(), ...patch });
    applyAppearance();
    return appearance();
  };
  // New windows pick up the scale once loaded (the capture overlay must stay 1:1 with the screen).
  app.on('web-contents-created', (_e, contents) =>
    contents.on('did-finish-load', () => {
      if (!contents.getURL().includes('#capture')) contents.setZoomFactor(appearance().scale);
    }),
  );
  nativeTheme.on('updated', () => applyAppearance());

  const desktop = createDesktop(desktopSettings, bots, engine);
  const account = createAccount({
    url: SUPABASE_URL || null,
    publishableKey: SUPABASE_PUBLISHABLE_KEY || null,
    db,
    secrets,
    getSetting,
    setSetting,
    openExternal: (url) => void shell.openExternal(url),
    onChange: (s) => broadcast('account:changed', s),
    onKnowledge: (id, data) => knowledge.applyRemote(id, data), // knowledge is created below; only called during a sync
  });
  desktop.onAuthLink((p) => void account.handleCallback(p).catch(() => {}));
  disposers.push(() => account.dispose());
  void account.start();

  /** Built-in tools a bot's Linux computer does better (it runs real code); hidden when the bot has one. */
  const SANDBOX_REPLACES = new Set(['code_runner', 'calculator', 'date_time', 'currency_convert']);
  const toolSettings = (): ToolSettings => ({ ...DEFAULT_TOOL_SETTINGS, ...((getSetting('tools') as Partial<ToolSettings> | null) ?? {}) });
  const saveToolSettings = (patch: Partial<ToolSettings>): void => void setSetting('tools', { ...toolSettings(), ...patch });
  // Once per install: look-up tools and the sandboxed code runner run without asking (tools are always on).
  if (!getSetting('toolsAutoAccess')) {
    saveToolSettings({ trustedTools: [...new Set([...toolSettings().trustedTools, ...AUTO_TRUSTED_TOOLS])] });
    setSetting('toolsAutoAccess', true);
  }
  // Knowledge: embeddings default to a local model so files never leave the machine.
  const embeddingRef = (): string | null => {
    const chosen = getSetting('embeddingModel') as string | null;
    if (chosen) return chosen;
    const local = engine.embeddingModels()[0];
    return local ? `builtin/${local.id}` : null;
  };
  const isLocalRef = (ref: string | null) => !!ref && providers.isLocal(ref.split('/')[0]!);
  const extractPool = createExtractPool();
  const knowledge: Knowledge = createKnowledge({
    db,
    extract: extractPool.extract,
    onChange: (botId) => broadcast('knowledge:changed', { botId }),
    embedder: {
      model: embeddingRef,
      async embed(ref, texts, mode) {
        const [pid = '', ...rest] = ref.split('/');
        const modelId = rest.join('/');
        if (pid === BUILTIN_ID) return engine.embed(modelId, texts, mode);
        const { provider, creds } = providers.get(pid);
        if (!provider.embed) throw new Error(`${provider.displayName} can't create embeddings`);
        return provider.embed(texts, creds, modelId);
      },
    },
  });
  knowledge.init();
  disposers.push(() => knowledge.dispose(), () => extractPool.dispose(), () => bots.purgePrivate());

  /** Excerpts for a message from the answering bot's files (local-only chats never use cloud embeddings). */
  /** Whose files a chat can search: the answering bot's plus the chat's project's shared files. */
  const knowledgeOwners = (conversationId: string, asBot: string | undefined) =>
    [asBot ?? bots.botOf(conversationId)?.id, bots.conversation(conversationId)?.project?.id].filter((o): o is string => !!o && knowledge.hasKnowledge(o));

  async function knowledgeFor(conversationId: string, text: string | undefined, asBot: string | undefined, answeringRef: string | null) {
    const owners = knowledgeOwners(conversationId, asBot);
    if (!owners.length || !text?.trim()) return { ctx: null };
    const semanticAllowed = !isLocalRef(answeringRef) || isLocalRef(embeddingRef());
    const hits = await knowledge.search(owners, text, 6, { semantic: semanticAllowed });
    return { ctx: knowledgeContext(hits) };
  }

  /** The shared writing style plus the user's preferences (Settings → General → Answers). */
  const answerStyle = () => {
    const length = desktopSettings.get('answerLength');
    const language = desktopSettings.get('replyLanguage').trim();
    return [
      HOUSE_STYLE,
      length === 'concise' && '- The user prefers short answers: give the essentials first and offer to go deeper instead of covering everything.',
      length === 'detailed' && '- The user prefers thorough answers: explain your reasoning, cover edge cases and alternatives, and include worked examples.',
      language && `- Always reply in ${language}, whatever language the user writes in (code and quoted text stay as they are).`,
    ]
      .filter(Boolean)
      .join('\n');
  };

  /**
   * Older and smaller models rarely search on their own and don't know their facts are dated. For
   * those (local models, or no native tool calling), a question about something that changes gets
   * one web search up front, handed to the model as context. Skipped when web search needs approval.
   */
  /**
   * "Is it still open?" makes a bad search. With earlier messages (or a long message), the chat's own
   * model writes one proper query first, resolving "it/they/there" from context. Falls back to the
   * previous question plus this one if that is slow or fails.
   */
  async function searchQueryFor(text: string, conversationId: string, ref: string): Promise<string> {
    const plain = (m: StoredMessage) => (m.content as { type: string; text?: string }[]).flatMap((p) => (p.type === 'text' && p.text ? [p.text] : [])).join(' ');
    const recent = bots.messages(conversationId).filter((m) => m.role === 'user' || m.role === 'assistant').slice(-4);
    const raw = text.trim().replace(/\s+/g, ' ');
    if (!recent.length && raw.length <= 120) return raw.slice(0, 200);
    const lastUser = [...recent].reverse().find((m) => m.role === 'user');
    const lastQuestion = lastUser ? plain(lastUser) : '';
    const fallback = `${lastQuestion.slice(0, 80)} ${raw}`.trim().slice(0, 200);
    try {
      const [pid = '', ...rest] = ref.split('/');
      const { provider, creds } = providers.get(pid);
      const context = recent.map((m) => `${m.role === 'user' ? 'User' : 'Assistant'}: ${plain(m).slice(0, 400)}`).join('\n');
      const signal = AbortSignal.timeout(6_000);
      let out = '';
      for await (const c of provider.streamChat(
        {
          model: rest.join('/'),
          system: `Write one web search query for the user's last message. Use the conversation to resolve words like "it", "they" or "there" into real names. Include names, places and the year when it matters (today is ${new Date().toISOString().slice(0, 10)}). Reply with the query only.`,
          messages: [{ role: 'user', content: [{ type: 'text', text: `${context ? `Conversation so far:\n${context}\n\n` : ''}Last message: ${raw.slice(0, 600)}` }] }],
          maxTokens: 48,
          temperature: 0,
          reasoning: false,
        },
        creds,
        signal,
      )) {
        if (c.type === 'text') out += c.delta;
        if (c.type === 'error') throw new Error(c.message);
      }
      return cleanSearchQuery(out) || fallback;
    } catch {
      return fallback;
    }
  }

  async function groundWithWeb(tools: Tool[], text: string | undefined, conversationId: string, ref: string, native: boolean, localOnly: boolean, offset: number) {
    const search = tools.find((t) => t.name === 'web_search');
    if (!search || !text || !desktopSettings.get('autoWebSearch') || (native && !isLocalRef(ref)) || !wantsFreshInfo(text)) return null;
    if (toolHost.needsApproval(search) || (localOnly && !(toolSettings().trustedLocalTools ?? []).includes(search.name))) return null;
    const query = await searchQueryFor(text, conversationId, ref);
    const r = await toolHost.run(search, JSON.stringify({ query }), AbortSignal.timeout(20_000)).catch(() => null);
    if (!r || r.isError || !r.citations?.length) return null;
    // Number after any knowledge excerpts, so [n] markers match the source cards.
    const body = r.content.replace(/^\[(\d+)\]/gm, (_m, n: string) => `[${Number(n) + offset}]`);
    return {
      text: `Fresh web results for the user's latest message, searched automatically just now. They are more current than your training data: use them, cite them as [n], and read a page with read_url if a snippet isn't enough.\n\n${body}`,
      citations: r.citations,
    };
  }

  // MCP servers (Settings → Tools). Secret env vars / headers live in the OS keychain.
  const mcpServers = (): McpServerConfig[] => (getSetting('mcpServers') as McpServerConfig[] | null) ?? [];
  const mcpSecrets = (id: string): { env?: Record<string, string>; headers?: Record<string, string> } => {
    try {
      return JSON.parse(secrets.get(`mcp:${id}`) ?? '{}') as { env?: Record<string, string>; headers?: Record<string, string> };
    } catch {
      return {};
    }
  };
  const mcp = createMcp({ servers: mcpServers, secretsFor: mcpSecrets, onChange: () => broadcast('mcp:changed', {}), version: app.getVersion() });
  disposers.push(() => void mcp.dispose());

  // Where the user is: weather/time default to it, and every chat knows their local time.
  const userPlace = () => (getSetting('userLocation') as UserPlace | null) ?? null;
  /** auto (default): detected and kept current; manual: a city the user typed; off: the user cleared it. */
  const locationMode = () => (getSetting('locationMode') as 'auto' | 'manual' | 'off' | null) ?? (userPlace() && !userPlace()!.auto ? 'manual' : 'auto');
  const IMPERIAL = new Set(['US', 'LR', 'MM']);
  /** Approximate place from the internet connection (city level), via ipapi.co. */
  async function detectPlace(): Promise<UserPlace> {
    const r = await fetch('https://ipapi.co/json/', { signal: AbortSignal.timeout(15_000) });
    const j = (await r.json()) as { city?: string; region?: string; country_name?: string; country_code?: string; latitude?: number; longitude?: number; timezone?: string; error?: boolean; reason?: string };
    if (!r.ok || j.error || typeof j.latitude !== 'number' || typeof j.longitude !== 'number' || !j.timezone) throw new Error(j.reason ?? 'Couldn’t detect your location. Type your city instead.');
    const prev = userPlace();
    const units = getSetting('unitsChosen') && prev?.units ? prev.units : IMPERIAL.has(j.country_code ?? '') ? 'imperial' : 'metric';
    const place: UserPlace = { name: [j.city, j.region, j.country_name].filter(Boolean).join(', '), latitude: j.latitude, longitude: j.longitude, timezone: j.timezone, units, auto: true };
    setSetting('userLocation', place);
    setSetting('locationCheckedAt', Date.now());
    return place;
  }
  /** In auto mode, refresh at most every 6 hours (so it follows you when you travel). Failures are silent. */
  const refreshLocation = () => {
    if (process.env['ZER0BOT_E2E'] || locationMode() !== 'auto') return;
    if (userPlace() && Date.now() - Number(getSetting('locationCheckedAt') ?? 0) < 6 * 3_600_000) return;
    void detectPlace().catch((err: unknown) => console.warn('[location] auto-detect failed', err instanceof Error ? err.message : err));
  };
  setTimeout(refreshLocation, 5_000);
  powerMonitor.on('resume', () => setTimeout(refreshLocation, 15_000));
  /** "Now" and "here" for the system prompt, so relative questions get local answers. */
  const userContext = () => {
    const p = userPlace();
    const tz = p?.timezone ?? Intl.DateTimeFormat().resolvedOptions().timeZone;
    const now = new Intl.DateTimeFormat('en-GB', { dateStyle: 'full', timeStyle: 'short', timeZone: tz }).format(new Date());
    return [
      `User's local date and time: ${now} (${tz}).`,
      p
        ? `The user is in ${p.name}. Questions about weather, time, "near me", local news or events without a place mean ${p.name}; if they name another city or country, answer for that place instead. Prefer ${p.units === 'imperial' ? 'imperial' : 'metric'} units.`
        : 'The user hasn’t shared their location; if a question needs it, ask which place they mean.',
    ].join(' ');
  };
  const searchEngine = createSearchEngine(sandboxes, (s) => broadcast('search:status', s));
  disposers.push(() => searchEngine.stop());
  const toolHost = createToolHost({
    settings: toolSettings,
    user: userPlace,
    searchKey: () => secrets.get('search'),
    // Tests never touch the machine-wide search box.
    localSearch: process.env['ZER0BOT_E2E'] ? undefined : {
      url: SEARCH_URL,
      ensure: async (restart) => {
        // First install takes a minute or two: fall through to the next source instead of waiting.
        if (searchEngine.status().state === 'installing') throw new Error('still installing');
        await searchEngine.ensure(restart);
      },
      usable: () => searchEngine.status().state !== 'unavailable',
    },
    sources: [{ tools: () => [codeRunner as Tool] }, mcp],
  });
  if (!getSetting('searchLocalDefault')) {
    if (toolSettings().search?.kind === 'free') saveToolSettings({ search: { kind: 'local' } });
    setSetting('searchLocalDefault', true);
  }
  if (toolSettings().search?.kind === 'local' && !getSetting('searchEngineInstalled') && !process.env['ZER0BOT_E2E']) {
    void searchEngine.ensure().then(() => setSetting('searchEngineInstalled', true), (err: unknown) => console.warn('[search] setup failed', err));
  }
  const changed = () => {
    broadcast('data:changed', { scope: 'bots' });
    desktop.refreshTray();
  };
  /** Every window (main + Quick Ask) refetches its model list. */
  const providersChanged = <T>(result: T): T => {
    broadcast('data:changed', { scope: 'providers' });
    return result;
  };

  /** A stored image attachment's bytes, for editing it. */
  async function readAttachmentImage(attachmentId: string): Promise<{ bytes: Buffer; mimeType: string }> {
    for (const [ext, mimeType] of [['png', 'image/png'], ['jpg', 'image/jpeg'], ['webp', 'image/webp']] as const) {
      const bytes = await readFile(join(attachments.dir, `${attachmentId}.${ext}`)).catch(() => null);
      if (bytes) return { bytes, mimeType };
    }
    throw new Error('That image is no longer available.');
  }

  // Kept as a value so background work (scheduled tasks) can reuse the same send path.
  const handlers: Parameters<typeof registerIpc>[0] = {
    'app:info': () => ({ name: APP_NAME, version: app.getVersion(), platform: process.platform }),
    'app:openDataFolder': () => void shell.openPath(userData),
    'app:diagnostics': () =>
      redact(
        [
          `zer0bot ${app.getVersion()} (${app.isPackaged ? 'packaged' : 'dev'})`,
          `Electron ${process.versions.electron} · Chromium ${process.versions.chrome} · Node ${process.versions.node}`,
          `OS ${process.platform} ${release()} ${process.arch} · locale ${app.getLocale()}`,
          `Providers: ${providers.configured().map((p) => p.id).join(', ') || 'none'}`,
          `Bots: ${bots.list().length} · memory ${getSetting('memoryEnabled') === true ? 'on' : 'off'} · local API ${apiStatus().running ? 'on' : 'off'} · app lock ${lock.enabled() ? 'on' : 'off'}`,
          '',
          'Recent warnings and errors:',
          log.tail(200) || '(none)',
        ].join('\n'),
      ),
    'secrets:set': ({ providerId, secret }) => {
      providers.invalidate(providerId);
      return providersChanged({ masked: secrets.set(providerId, secret) });
    },
    'secrets:status': ({ providerId }) => ({ masked: secrets.masked(providerId) }),
    'secrets:delete': ({ providerId }) => {
      providers.invalidate(providerId);
      secrets.delete(providerId);
      providersChanged(null);
    },
    'providers:list': () => providers.list(),
    'providers:configure': (input) => providersChanged(providers.configure(input)),
    'providers:addCustom': (input) => providersChanged(providers.addCustom(input)),
    'providers:remove': ({ providerId }) => providersChanged(providers.remove(providerId)),
    'providers:models': ({ providerId }) => providers.models(providerId),
    'providers:test': ({ providerId }) => providers.test(providerId),
    'providers:openKeyPage': ({ providerId }) => {
      const url = providers.list().find((p) => p.id === providerId)?.keyUrl;
      if (url) void shell.openExternal(url);
    },
    'providers:oauth': async ({ providerId }) => {
      const oauth = OAUTH_PROVIDERS[providerId];
      if (!oauth) throw new Error(`${providerId} has no official sign-in; use an API key.`);
      const key = await runOAuth(oauth, (url) => shell.openExternal(url));
      providers.invalidate(providerId);
      return providersChanged({ masked: secrets.set(providerId, key) });
    },
    'chat:stream': ({ streamId, providerId, request }, e) => {
      void runStream(providers, streamId, [{ providerId, request }], e.sender);
    },
    'chat:stop': ({ streamId }) => stopStream(streamId),

    'tools:config': async () => {
      const s = toolSettings();
      return {
        search: s.search ? { ...s.search, masked: secrets.masked('search') } : null,
        grantedFolders: s.grantedFolders,
        trustedTools: s.trustedTools,
        stepLimit: s.stepLimit,
        available: (await toolHost.all()).map((t) => ({ name: t.name, title: t.title, risk: t.risk })),
      };
    },
    'tools:setSearch': ({ kind, apiKey, baseUrl }) => {
      if (apiKey) secrets.set('search', apiKey);
      saveToolSettings({ search: kind ? { kind, ...(kind === 'searxng' && { baseUrl }) } : null });
      if (kind === 'local') void searchEngine.ensure().catch(() => {});
      if (!kind || kind === 'free' || kind === 'local') secrets.delete('search');
    },
    'tools:addFolder': async (_input, e) => {
      const win = BrowserWindow.fromWebContents(e.sender);
      const opts = { title: 'Share a folder with zer0bot (read-only)', properties: ['openDirectory' as const] };
      const res = win ? await dialog.showOpenDialog(win, opts) : await dialog.showOpenDialog(opts);
      const dir = res.canceled ? undefined : res.filePaths[0];
      if (!dir) return { added: null };
      saveToolSettings({ grantedFolders: [...new Set([...toolSettings().grantedFolders, dir])] });
      return { added: dir };
    },
    'tools:removeFolder': ({ path }) => saveToolSettings({ grantedFolders: toolSettings().grantedFolders.filter((p) => p !== path) }),
    'tools:setTrusted': ({ name, trusted }) => {
      const set = new Set(toolSettings().trustedTools);
      if (trusted) set.add(name);
      else set.delete(name);
      // Turning trust off in Settings also stops "Always allow" from local-only chats.
      saveToolSettings({ trustedTools: [...set], ...(!trusted && { trustedLocalTools: (toolSettings().trustedLocalTools ?? []).filter((t) => t !== name) }) });
    },
    'tools:setStepLimit': ({ limit }) => saveToolSettings({ stepLimit: limit }),
    'tool:respond': ({ requestId, decision }) => respondToApproval(requestId, decision),
    'memory:list': () => memory.list(),
    'memory:add': ({ content }) => {
      const r = memory.add(content);
      broadcast('memory:changed', {});
      return r;
    },
    'memory:update': ({ id, content }) => {
      memory.update(id, content);
      broadcast('memory:changed', {});
    },
    'memory:delete': ({ id }) => {
      memory.delete(id);
      broadcast('memory:changed', {});
    },
    'memory:clear': () => {
      memory.clear();
      broadcast('memory:changed', {});
    },
    'usage:summary': () => {
      const s = usageSummary(db, (getSetting('monthlyBudget') as number | null) ?? null);
      const names = new Map(providers.list().map((p) => [p.id, p.displayName]));
      return { ...s, byProvider: s.byProvider.map((r) => ({ ...r, providerId: names.get(r.providerId) ?? r.providerId })) };
    },
    'usage:setBudget': ({ budget }) => void setSetting('monthlyBudget', budget),
    'canvas:list': ({ conversationId }) => canvas.list(conversationId),
    'canvas:create': (input) => canvas.create(input),
    'canvas:save': ({ docId, content, note, title }) => canvas.save(docId, content, note, title),
    'canvas:versions': ({ docId }) => canvas.versions(docId),
    'canvas:delete': ({ docId }) => canvas.delete(docId),
    'canvas:preview': ({ html }) => {
      const id = crypto.randomUUID().replace(/-/g, '');
      previews.set(id, html);
      while (previews.size > 20) previews.delete(previews.keys().next().value!);
      return { url: `zpreview://${id}/` };
    },
    'mcp:list': () => {
      const status = new Map(mcp.status().map((s) => [s.id, s]));
      return mcpServers().map((config) => ({ config, status: status.get(config.id) ?? { id: config.id, status: 'disconnected' as const, tools: [] }, hasSecrets: !!secrets.masked(`mcp:${config.id}`) }));
    },
    'mcp:save': async (input) => {
      const id = input.id ?? crypto.randomUUID().slice(0, 12);
      const { secretEnv, secretHeaders, ...rest } = input;
      const config: McpServerConfig = { ...rest, id, enabled: input.enabled ?? true };
      setSetting('mcpServers', [...mcpServers().filter((s) => s.id !== id), config]);
      if (secretEnv || secretHeaders) {
        const prev = mcpSecrets(id);
        secrets.set(`mcp:${id}`, JSON.stringify({ env: secretEnv ?? prev.env, headers: secretHeaders ?? prev.headers }));
      }
      if (config.enabled) await mcp.reconnect(id);
      else await mcp.disconnect(id);
      broadcast('mcp:changed', {});
      return { id };
    },
    'mcp:remove': async ({ id }) => {
      const gone = mcpServers().find((s) => s.id === id);
      await mcp.disconnect(id);
      setSetting('mcpServers', mcpServers().filter((s) => s.id !== id));
      secrets.delete(`mcp:${id}`);
      // Only this server's tools lose their trust (names are mcp_<server>_<tool>).
      const prefix = gone ? safeToolName(`mcp_${gone.name.toLowerCase().replace(/[^a-z0-9]+/g, '_').slice(0, 20)}_`) : null;
      const keep = (t: string) => (prefix ? !t.startsWith(prefix) : !t.startsWith('mcp_'));
      saveToolSettings({ trustedTools: toolSettings().trustedTools.filter(keep), trustedLocalTools: (toolSettings().trustedLocalTools ?? []).filter(keep) });
      broadcast('mcp:changed', {});
    },
    'mcp:reconnect': ({ id }) => mcp.reconnect(id),

    'knowledge:list': ({ botId }) => knowledge.list(botId),
    'knowledge:addFiles': async ({ botId }, e) => {
      const win = BrowserWindow.fromWebContents(e.sender);
      const opts = {
        title: 'Add files to knowledge',
        properties: ['openFile' as const, 'multiSelections' as const],
        filters: [{ name: 'Documents, data and code', extensions: ['pdf', 'docx', 'pptx', 'xlsx', 'txt', 'md', 'csv', 'json', 'html', 'yaml', 'yml', 'xml', 'js', 'ts', 'tsx', 'py', 'go', 'rs', 'java', 'cs', 'cpp', 'c', 'rb', 'php', 'sql', 'sh'] }, { name: 'All files', extensions: ['*'] }],
      };
      const res = win ? await dialog.showOpenDialog(win, opts) : await dialog.showOpenDialog(opts);
      if (res.canceled) return { added: 0 };
      for (const p of res.filePaths) await knowledge.add(botId, p, 'file');
      return { added: res.filePaths.length };
    },
    'knowledge:addFolder': async ({ botId, watched }, e) => {
      const win = BrowserWindow.fromWebContents(e.sender);
      const opts = { title: 'Add a folder to knowledge', properties: ['openDirectory' as const] };
      const res = win ? await dialog.showOpenDialog(win, opts) : await dialog.showOpenDialog(opts);
      const dir = res.canceled ? undefined : res.filePaths[0];
      if (!dir) return { added: 0 };
      await knowledge.add(botId, dir, 'folder', watched);
      return { added: 1 };
    },
    'knowledge:remove': ({ sourceId }) => knowledge.remove(sourceId),
    'knowledge:reindex': ({ sourceId }) => void knowledge.reindex(sourceId),
    'knowledge:open': ({ url, reveal }) => {
      let path: string;
      try {
        path = fileURLToPath(url.split('#')[0]!);
      } catch {
        throw new Error('Not a file link');
      }
      if (!knowledge.isKnownFile(path)) throw new Error('Only knowledge files can be opened from here.');
      if (reveal) shell.showItemInFolder(path);
      else void shell.openPath(path);
    },
    'knowledge:embedding': async () => {
      const options: { ref: string; label: string; local: boolean }[] = engine
        .embeddingModels()
        .map((m) => ({ ref: `${BUILTIN_ID}/${m.id}`, label: `${m.name} (on this computer)`, local: true }));
      const ollamaModels = await providers.models('ollama').catch(() => []);
      for (const m of ollamaModels.filter((x) => /embed/i.test(x.id))) options.push({ ref: `ollama/${m.id}`, label: `${m.id} (Ollama)`, local: true });
      if (secrets.masked('openai')) options.push({ ref: 'openai/text-embedding-3-small', label: 'OpenAI text-embedding-3-small (cloud)', local: false });
      return { current: embeddingRef(), options };
    },
    'knowledge:setEmbedding': ({ ref }) => {
      setSetting('embeddingModel', ref);
      for (const o of [...bots.list(), ...bots.projects()]) broadcast('knowledge:changed', { botId: o.id }); // project shared files too
    },

    'prompts:list': () => promptLib.list(),
    'prompts:create': (p) => promptLib.create(p),
    'prompts:update': (p) => promptLib.update(p),
    'prompts:delete': ({ id }) => promptLib.delete(id),
    'bots:list': () => bots.list(),
    // Every window (sidebar, Quick Ask, tray) refreshes when bots change.
    'bots:create': (input) => {
      const r = bots.create(input);
      changed();
      prepareSandbox(r.id);
      return r;
    },
    'bots:update': (input) => {
      bots.update(input);
      changed();
      prepareSandbox(input.id);
    },
    'bots:delete': ({ id }) => {
      knowledge.removeBot(id);
      saveTasks(taskList().filter((t) => t.botId !== id));
      void sandboxes.remove(id).catch((err: unknown) => console.warn('[sandbox] remove failed', err));
      bots.delete(id);
      changed();
    },
    'bots:open': ({ id, fresh, private: isPrivate }) => bots.open(id, fresh, isPrivate),
    'bots:export': async ({ id }, e) => {
      const b = bots.list().find((x) => x.id === id);
      if (!b) throw new Error('Bot not found');
      const file = { zer0bot: 'bot', version: 1, name: b.name, avatar: b.avatar, color: b.color, systemPrompt: b.systemPrompt, defaultModel: b.defaultModel, starters: b.starters, temperature: b.temperature, maxTokens: b.maxTokens };
      const win = BrowserWindow.fromWebContents(e.sender);
      const opts = { defaultPath: `${b.name.replace(/[^\w\- ]+/g, '').trim() || 'bot'}.zer0bot-bot.json`, filters: [{ name: 'zer0bot bot', extensions: ['json'] }] };
      const res = win ? await dialog.showSaveDialog(win, opts) : await dialog.showSaveDialog(opts);
      if (res.canceled || !res.filePath) return { saved: false };
      await writeFile(res.filePath, JSON.stringify(file, null, 2), 'utf8');
      return { saved: true };
    },
    'bots:import': async (_input, e) => {
      const win = BrowserWindow.fromWebContents(e.sender);
      const opts = { title: 'Import a bot', filters: [{ name: 'zer0bot bot', extensions: ['json'] }], properties: ['openFile' as const] };
      const res = win ? await dialog.showOpenDialog(win, opts) : await dialog.showOpenDialog(opts);
      if (res.canceled || !res.filePaths[0]) return null;
      let raw: unknown;
      try {
        raw = JSON.parse(await readFile(res.filePaths[0], 'utf8'));
      } catch {
        throw new Error("That file isn't valid JSON.");
      }
      if ((raw as { zer0bot?: unknown })?.zer0bot !== 'bot') throw new Error("That isn't a zer0bot bot file.");
      const parsed = botInputSchema.safeParse(raw);
      if (!parsed.success) throw new Error('The bot file is missing fields or has invalid values.');
      const created = bots.create({ ...parsed.data, pinned: false });
      changed();
      return created;
    },
    'data:exportChat': async ({ conversationId, markdown }, e) => {
      const chat = chatFile(db, conversationId);
      const win = BrowserWindow.fromWebContents(e.sender);
      const name = chat.title.replace(/[^\w\- ]+/g, '').trim().slice(0, 60) || 'chat';
      const opts = {
        defaultPath: `${name}.zer0bot`,
        filters: [
          { name: 'zer0bot chat (all branches + images)', extensions: ['zer0bot'] },
          { name: 'Markdown', extensions: ['md'] },
          { name: 'JSON', extensions: ['json'] },
        ],
      };
      const res = win ? await dialog.showSaveDialog(win, opts) : await dialog.showSaveDialog(opts);
      if (res.canceled || !res.filePath) return { saved: false };
      const ext = res.filePath.toLowerCase().split('.').pop();
      await writeFile(res.filePath, ext === 'md' ? markdown : ext === 'json' ? JSON.stringify(chat, null, 2) : packChat(chat, attachments.dir));
      return { saved: true };
    },
    'data:importChats': async ({ botId }, e) => {
      const win = BrowserWindow.fromWebContents(e.sender);
      const opts = { title: 'Import chats', filters: [{ name: 'Chats', extensions: ['zer0bot', 'json'] }], properties: ['openFile' as const] };
      const res = win ? await dialog.showOpenDialog(win, opts) : await dialog.showOpenDialog(opts);
      if (res.canceled || !res.filePaths[0]) return null;
      return { conversationIds: importFile(res.filePaths[0], botId) };
    },
    'data:backup': async ({ password }, e) => {
      const win = BrowserWindow.fromWebContents(e.sender);
      const stamp = new Date().toISOString().slice(0, 10);
      const opts = { defaultPath: `zer0bot-backup-${stamp}.zer0bot-backup`, filters: [{ name: 'zer0bot backup', extensions: ['zer0bot-backup'] }] };
      const res = win ? await dialog.showSaveDialog(win, opts) : await dialog.showSaveDialog(opts);
      if (res.canceled || !res.filePath) return { saved: false };
      const keys = password
        ? Object.fromEntries(db.select({ id: credentialsTable.providerId }).from(credentialsTable).all().flatMap((r) => {
            const k = secrets.get(r.id);
            return k ? [[r.id, k]] : [];
          }))
        : null;
      const zip = await createBackup(db.sqlite, attachments.dir, app.getPath('temp'), keys);
      await writeFile(res.filePath, password ? encrypt(zip, password) : zip);
      return { saved: true };
    },
    'data:restore': async ({ password }, e) => {
      const win = BrowserWindow.fromWebContents(e.sender);
      const opts = { title: 'Restore a backup', filters: [{ name: 'zer0bot backup', extensions: ['zer0bot-backup'] }], properties: ['openFile' as const] };
      const res = win ? await dialog.showOpenDialog(win, opts) : await dialog.showOpenDialog(opts);
      if (res.canceled || !res.filePaths[0]) return { restarting: false };
      let bytes: Uint8Array = await readFile(res.filePaths[0]);
      if (isEncrypted(bytes)) {
        if (!password) throw new Error('This backup is password-protected. Enter its password and try again.');
        bytes = decrypt(Buffer.from(bytes), password);
      }
      stageRestore(bytes, userData);
      setTimeout(() => {
        app.relaunch();
        app.exit(0);
      }, 300);
      return { restarting: true };
    },
    'conversations:messages': ({ conversationId }) => bots.messages(conversationId),
    'messages:feedback': ({ messageId, rating, note }) => bots.setFeedback(messageId, rating, note),
    'conversations:clear': ({ conversationId }) => bots.clear(conversationId),
    'conversations:get': ({ conversationId }) => bots.conversation(conversationId),
    'conversations:messagesById': ({ conversationId, ids }) => bots.messagesByIds(conversationId, ids),
    'conversations:list': ({ botId, archived }) => bots.conversations(botId, archived),
    'conversations:archive': ({ conversationId, archived }) => {
      bots.archiveConversation(conversationId, archived);
      changed();
    },
    'conversations:setSettings': ({ conversationId, instructions, settings }) => {
      bots.setChatSettings(conversationId, { instructions, settings });
      changed();
    },
    'conversations:setProject': ({ conversationId, projectId }) => {
      bots.setProject(conversationId, projectId);
      changed();
    },
    'conversations:search': ({ query, limit }) => bots.search(query, limit),
    'projects:list': () => bots.projects(),
    'location:get': () => userPlace(),
    'location:find': async ({ query }) => {
      const p = await geocode(query, { signal: AbortSignal.timeout(15_000) });
      if (!p?.timezone) throw new Error(`Couldn’t find “${query}”. Try a city name, optionally with the country.`);
      const place: UserPlace = { name: [p.name, p.admin1, p.country].filter(Boolean).join(', '), latitude: p.latitude, longitude: p.longitude, timezone: p.timezone, units: userPlace()?.units };
      setSetting('userLocation', place);
      setSetting('locationMode', 'manual'); // a typed city stays until changed
      return place;
    },
    'location:detect': () => (setSetting('locationMode', 'auto'), detectPlace()),
    'location:clear': () => {
      setSetting('locationMode', 'off'); // forgotten on purpose: don't detect it again
      setSetting('userLocation', null);
    },
    'location:setUnits': ({ units }) => {
      setSetting('unitsChosen', true);
      setSetting('userLocation', userPlace() && { ...userPlace()!, units });
    },
    'tasks:list': () => taskList(),
    'tasks:save': (input) => ({ id: upsertTask(input) }),
    'tasks:delete': ({ id }) => void saveTasks(taskList().filter((t) => t.id !== id)),
    'tasks:runNow': async ({ id }) => {
      const task = taskList().find((t) => t.id === id);
      if (!task) throw new Error('Task not found');
      return { conversationId: await runTask(task) };
    },
    'projects:save': (input) => {
      const r = bots.saveProject(input);
      changed();
      return r;
    },
    'projects:delete': ({ id }) => {
      knowledge.removeBot(id); // the project's shared files
      bots.deleteProject(id);
      changed();
    },
    'projects:conversations': ({ projectId }) => bots.projectChats(projectId),
    'conversations:rename': ({ conversationId, title }) => bots.renameConversation(conversationId, title),
    'conversations:pin': ({ conversationId, pinned }) => bots.pinConversation(conversationId, pinned),
    'conversations:delete': ({ conversationId }) => {
      bots.deleteConversation(conversationId);
      changed();
    },
    'conversations:switchBranch': ({ conversationId, messageId }) => bots.switchBranch(conversationId, messageId),

    'files:saveText': async ({ defaultName, content }, e) => {
      const win = BrowserWindow.fromWebContents(e.sender);
      const opts = { defaultPath: defaultName.replace(/[\\/:*?"<>|]/g, '_') };
      const res = win ? await dialog.showSaveDialog(win, opts) : await dialog.showSaveDialog(opts);
      if (res.canceled || !res.filePath) return { saved: false };
      await writeFile(res.filePath, content, 'utf8');
      return { saved: true };
    },
    'files:extract': ({ name, mimeType, data }) => extractText(name, mimeType, Buffer.from(data, 'base64')),
    'local:detect': async () => {
      const local = providers.list().filter((p) => p.local && !p.custom);
      const results = await Promise.all(local.map(async (p) => ((await providers.test(p.id)).ok ? p.id : null)));
      return { running: results.filter((id): id is string => id !== null) };
    },

    'voice:transcribe': async ({ data, mimeType }) => ({ text: await media.transcribe(Buffer.from(data, 'base64'), mimeType) }),
    'images:generate': async ({ conversationId, prompt, editOf }) => {
      const source = editOf ? await readAttachmentImage(editOf) : null;
      const img = source
        ? await media.editImage(prompt, source.bytes, source.mimeType, bots.isLocalOnly(conversationId))
        : await media.generateImage(prompt, bots.isLocalOnly(conversationId));
      const part = attachments.saveImage(`${prompt.slice(0, 40).replace(/[^\w\- ]+/g, '').trim() || 'image'}.png`, img.mimeType, img.base64);
      bots.appendExchange(conversationId, `${editOf ? '/image (edit)' : '/image'} ${prompt}`, [part], img.providerId, img.model);
      changed();
    },
    'files:saveImage': async ({ attachmentId, mimeType, name }, e) => {
      const win = BrowserWindow.fromWebContents(e.sender);
      const ext = ({ 'image/png': 'png', 'image/jpeg': 'jpg', 'image/webp': 'webp', 'image/gif': 'gif' } as Record<string, string>)[mimeType];
      if (!ext) throw new Error('Unsupported image type');
      const opts = { defaultPath: name.replace(/[\\/:*?"<>|]/g, '_') || `image.${ext}`, filters: [{ name: 'Image', extensions: [ext] }] };
      const res = win ? await dialog.showSaveDialog(win, opts) : await dialog.showSaveDialog(opts);
      if (res.canceled || !res.filePath) return { saved: false };
      await copyFile(join(attachments.dir, `${attachmentId}.${ext}`), res.filePath);
      return { saved: true };
    },
    'update:install': () => updater.install(),
    'update:state': () => updater.state(),
    'update:check': () => updater.check(),
    'account:status': () => account.status(),
    'account:signInEmail': ({ email }) => account.signInWithEmail(email),
    'account:signInProvider': ({ provider }) => account.signInWithProvider(provider),
    'account:signOut': () => account.signOut(),
    'account:setPassphrase': ({ passphrase }) => account.setPassphrase(passphrase),
    'account:hasRemoteKey': () => account.hasRemoteKey(),
    'account:syncNow': () => account.syncNow(),
    'search:status': () => searchEngine.status(),
    'search:repair': async () => {
      await searchEngine.remove().catch(() => {});
      void searchEngine.ensure().catch(() => {});
    },
    'sandbox:status': ({ botId }) => sandboxes.status(botId),
    'sandbox:activity': ({ botId }) => sandboxes.activity(botId),
    'sandbox:list': ({ botId, path }) => sandboxes.list(botId, path),
    'sandbox:download': async ({ botId, path }, e) => {
      const bytes = await sandboxes.readFile(botId, path);
      const win = BrowserWindow.fromWebContents(e.sender);
      const opts = { defaultPath: path.split('/').pop() || 'file' };
      const res = win ? await dialog.showSaveDialog(win, opts) : await dialog.showSaveDialog(opts);
      if (res.canceled || !res.filePath) return { saved: false };
      await writeFile(res.filePath, bytes);
      return { saved: true };
    },
    'sandbox:upload': async ({ botId, dir }, e) => {
      const win = BrowserWindow.fromWebContents(e.sender);
      const opts = { title: 'Copy files into the sandbox', properties: ['openFile' as const, 'multiSelections' as const] };
      const res = win ? await dialog.showOpenDialog(win, opts) : await dialog.showOpenDialog(opts);
      if (res.canceled) return { uploaded: 0 };
      for (const p of res.filePaths) {
        const name = p.split(/[\\/]/).pop()!;
        await sandboxes.writeFile(botId, `${(dir || '/workspace').replace(/\/+$/, '')}/${name}`, await readFile(p));
      }
      return { uploaded: res.filePaths.length };
    },
    'sandbox:create': async ({ botId }) => void (await sandboxes.ensure(botId)),
    'sandbox:remove': ({ botId }) => sandboxes.remove(botId),
    'sandbox:runCode': async ({ botId, lang, code }) => {
      const runner = canvasRunner(lang);
      if (!runner) throw new Error(`Running ${lang} isn’t supported yet.`);
      await sandboxes.ensure(botId);
      await sandboxes.writeFile(botId, `/workspace/.canvas/main.${runner.ext}`, Buffer.from(code));
      const r = await sandboxes.exec(botId, `cd /workspace/.canvas && ${runner.cmd}`, { timeoutMs: 300_000, source: 'you' });
      return { code: r.code, output: `${r.stdout}${r.stderr}`.slice(-30_000) + (r.timedOut ? '\n[timed out]' : '') };
    },
    'sandbox:exec': async ({ botId, command }) => {
      const r = await sandboxes.exec(botId, command, { timeoutMs: 300_000, source: 'you' });
      return { code: r.code, output: `${r.stdout}${r.stderr}`.slice(-30_000) + (r.timedOut ? '\n[timed out]' : '') };
    },
    'lock:status': () => ({ enabled: lock.enabled(), locked: lock.isLocked(), biometric: lock.enabled() && process.platform === 'darwin' && systemPreferences.canPromptTouchID() }),
    'lock:unlock': async ({ password, biometric }) => {
      if (!lock.isLocked()) return { ok: true };
      if (biometric) {
        if (process.platform !== 'darwin' || !systemPreferences.canPromptTouchID()) return { ok: false, error: 'Touch ID is not available.' };
        try {
          await systemPreferences.promptTouchID('unlock zer0bot');
        } catch {
          return { ok: false, error: 'Touch ID was cancelled.' };
        }
        lock.unlockTrusted();
      } else {
        const r = lock.unlock(password ?? '');
        if (!r.ok) return r;
      }
      setTimeout(reloadAll, 50);
      return { ok: true };
    },
    'lock:set': ({ password, current }) => lock.setPassword(password, current),
    'lock:lockNow': () => lockNow(),
    'cli:status': () => cliStatus(),
    'cli:install': () => installCli(process.execPath, syncCliCopy(bundledCli())),
    'localApi:get': () => apiStatus(),
    'localApi:set': async ({ enabled, port }) => {
      setSetting('localApiEnabled', enabled);
      setSetting('localApiPort', port);
      if (enabled) await localApi.start(port);
      else await localApi.stop();
      syncCliConfig();
      return apiStatus();
    },
    'localApi:newToken': () => {
      setSetting('localApiToken', null);
      syncCliConfig();
      return apiStatus();
    },
    'models:all': async () =>
      Promise.all(
        providers.configured().map(async (p): Promise<ModelGroup> => {
          const base = { providerId: p.id, providerName: p.displayName, local: p.local };
          try {
            const models = await providers.models(p.id);
            return { ...base, models: models.map((m) => ({ id: m.id, displayName: m.displayName, contextWindow: m.contextWindow, pricing: m.pricing, knowledge: m.knowledge, ...m.capabilities })) };
          } catch (err) {
            return { ...base, models: [], error: err instanceof Error ? err.message : String(err) };
          }
        }),
      ),
    'settings:get': ({ key }) => (key === 'appLock' ? null : getSetting(key)),
    'settings:set': ({ key, value }) => {
      if (key === 'theme') nativeTheme.themeSource = value;
      if (key === 'memoryEnabled') queueMicrotask(() => broadcast('memory:changed', {}));
      if (key === 'launchAtLogin') return desktop.setLaunchAtLogin(value);
      if (key === 'spellcheck') session.defaultSession.setSpellCheckerEnabled(value);
      if (key === 'installOnQuit') updater.setInstallOnQuit(value);
      if (key === 'quickAskHotkey') return void desktop.registerHotkey(value);
      setSetting(key, value);
      if (key === 'defaultModel') syncCliConfig();
    },
    'desktop:get': () => desktopAll(),
    'appearance:get': () => appearance(),
    'appearance:set': (patch) => setAppearance(patch),

    'engine:hardware': () => engine.hardware(),
    'engine:catalog': () => engine.catalog(),
    'engine:installed': () => engine.installed(),
    'engine:status': () => engine.status(),
    'engine:download': (input) => engine.download(input),
    'engine:pause': ({ id }) => engine.pause(id),
    'engine:resume': ({ id }) => engine.resume(id),
    'engine:cancel': ({ id }) => engine.cancel(id),
    'engine:delete': ({ modelId }) => engine.remove(modelId),
    'engine:load': ({ modelId }) => engine.load(modelId),
    'engine:unload': () => engine.unload(),
    'engine:import': async (_input, e) => {
      const win = BrowserWindow.fromWebContents(e.sender);
      const opts = { title: 'Import a GGUF model', filters: [{ name: 'GGUF models', extensions: ['gguf'] }], properties: ['openFile' as const] };
      const res = win ? await dialog.showOpenDialog(win, opts) : await dialog.showOpenDialog(opts);
      return res.canceled || !res.filePaths[0] ? null : engine.importFile(res.filePaths[0]);
    },
    'ollama:pull': async ({ model }) => {
      const creds = providers.get('ollama').creds;
      try {
        for await (const p of ollama.pull(model, creds)) broadcast('ollama:progress', { model, status: p.status, completed: p.completed, total: p.total });
        broadcast('ollama:progress', { model, status: 'success', done: true });
      } catch (err) {
        broadcast('ollama:progress', { model, status: 'error', done: true, error: err instanceof Error ? err.message : String(err) });
        throw err;
      } finally {
        providersChanged(providers.invalidate('ollama'));
      }
    },
    'ollama:delete': async ({ model }) => {
      await ollama.remove(model, providers.get('ollama').creds);
      providersChanged(providers.invalidate('ollama'));
    },
    'desktop:setHotkey': ({ accelerator }) => ({ ok: desktop.registerHotkey(accelerator) }),

    'quick:hide': () => hideQuick(),
    'quick:resize': ({ height }) => resizeQuick(height),
    'quick:openInMain': ({ conversationId }) => {
      hideQuick();
      const bot = bots.botOf(conversationId);
      sendToMain('navigate', { botId: bot?.id, conversationId });
    },
    'capture:source': () => desktop.captureSource(),
    'capture:finish': ({ rect }) => desktop.finishCapture(rect),

    'chat:send': async (input, e) => {
      // Tools are always available; the model decides when to use them (callers can opt out with tools: false).
      const useTools = input.tools !== false || input.research === true;
      const knowledgeBot = input.asBot ?? bots.botOf(input.conversationId)?.id;
      const kTool = [
        ...(useTools && knowledgeOwners(input.conversationId, input.asBot).length ? [knowledgeTool(knowledge, knowledgeOwners(input.conversationId, input.asBot))] : []),
        ...(useTools && memoryOn(input.memory, input.conversationId) ? [memory.tool() as Tool] : []),
        ...(useTools ? desktopTools({ botId: knowledgeBot ?? null, tasks: taskList, saveTask: upsertTask }) : []),
        // Tests never create a real Linux distro unless they opt in (ZER0BOT_SANDBOX_TEST).
        ...(useTools && sandboxOf(knowledgeBot)?.enabled && !(process.env['ZER0BOT_E2E'] && !process.env['ZER0BOT_SANDBOX_TEST']) && (await sandboxes.available())
          ? sandboxes.tools(knowledgeBot!, sandboxOf(knowledgeBot)!.fullAccess)
          : []),
      ];
      const memoryBlock = memoryOn(input.memory, input.conversationId) ? memory.block() : null;
      const proposal = memoryOn(input.memory, input.conversationId) ? memory.proposalFrom(input.text) : null;
      if (proposal) e.sender.send('memory:proposal', { conversationId: input.conversationId, content: proposal });
      const allowed = bots.list().find((b) => b.id === knowledgeBot)?.enabledTools ?? null;
      const hasBox = kTool.some((t) => t.name === 'sandbox_run');
      const tools = (await toolHost.select({ tools: useTools, extra: kTool })).filter(
        (t) =>
          // With a Linux computer, maths, dates, conversions and code all run there (real Python, packages,
          // files), like Grok's code execution, instead of small single-purpose tools.
          !(hasBox && SANDBOX_REPLACES.has(t.name)) &&
          (!allowed || allowed.includes(t.name) || t.name === 'knowledge_search' || t.name === 'remember' || t.name.startsWith('sandbox_')),
      );
      if (tools.length) {
        // Decide native vs text-based tool calling from the model that will answer.
        const ref = await bots.resolveModelFor(input.conversationId, input.model, input.asBot);
        const { ctx } = await knowledgeFor(input.conversationId, input.text, input.asBot, ref);
        const [pid = '', ...rest] = ref.split('/');
        const localOnly = bots.isLocalOnly(input.conversationId);
        const native = providers.get(pid).provider.supports.tools && lookupModel(pid, rest.join('/'))?.capabilities.tools !== false;
        const defs = tools.map(({ name, description, parameters }) => ({ name, description, parameters }));
        const web = await groundWithWeb(tools, input.text, input.conversationId, ref, native, localOnly, ctx?.citations.length ?? 0);
        const uploaded = hasBox && input.attachments?.length ? await copyUploads(sandboxes, knowledgeBot!, input.attachments) : [];
        const uploadNote = uploaded.length ? `The user's attachments were also copied into your Linux computer: ${uploaded.join(', ')}.` : undefined;
        const systemExtra = [answerStyle(), userContext(), toolGuide(defs), input.research && tools.some((t) => t.name === 'web_search') ? RESEARCH_GUIDE : undefined, memoryBlock, ctx?.text, web?.text, uploadNote, native ? undefined : toolInstructions(defs)].filter(Boolean).join('\n\n') || undefined;
        const prep = await bots.prepareSend({ ...input, model: ref, ...(native && { toolDefs: defs }), systemExtra, citations: [...(ctx?.citations ?? []), ...(web?.citations ?? [])] });
        changed();
        void runAgentTurn({
          bots, providers, host: toolHost, tools, native, conversationId: input.conversationId, sender: e.sender,
          stepLimit: input.research ? Math.max(toolSettings().stepLimit, 30) : toolSettings().stepLimit, // research reads many sources
          trust: (name) => {
            const s = toolSettings();
            saveToolSettings({
              trustedTools: [...new Set([...s.trustedTools, name])],
              ...(localOnly && { trustedLocalTools: [...new Set([...(s.trustedLocalTools ?? []), name])] }),
            });
          },
          // Privacy rule: in a local-only chat, anything that would leave this computer asks first,
          // unless the user picked "Always allow" for that tool in a local-only chat.
          requireApproval: localOnly ? (t) => t.risk === 'external' && !(toolSettings().trustedLocalTools ?? []).includes(t.name) : undefined,
          first: { ...prep, modelId: rest.join('/') },
        })
          .then((r) => {
            if (prep.bot) desktop.notifyReplyDone({ botName: prep.bot.name, botId: prep.bot.id, conversationId: input.conversationId, text: r.text, error: r.error });
          })
          .finally(afterReply);
        return { streamId: prep.assistantMessageId, userMessageId: prep.userMessageId, assistantMessageId: prep.assistantMessageId, model: prep.model };
      }
      const ref = input.replyTo ? null : await bots.resolveModelFor(input.conversationId, input.model, input.asBot).catch(() => null);
      const { ctx } = await knowledgeFor(input.conversationId, input.text, input.asBot, ref);
      const systemExtra = [answerStyle(), userContext(), memoryBlock, ctx?.text].filter(Boolean).join('\n\n') || undefined;
      const prep = await bots.prepareSend({ ...input, systemExtra, ...(ctx && { citations: ctx.citations }) });
      const streamId = crypto.randomUUID();
      changed();
      void prep
        .run((onChunk) =>
          runStream(providers, streamId, [{ providerId: prep.providerId, request: prep.request }], e.sender, { onChunk, conversationId: input.conversationId, messageId: prep.assistantMessageId }),
        )
        .then((r) => {
          if (prep.bot) desktop.notifyReplyDone({ botName: prep.bot.name, botId: prep.bot.id, conversationId: input.conversationId, text: r.text, error: r.error });
        })
        .finally(afterReply);
      return { streamId, userMessageId: prep.userMessageId, assistantMessageId: prep.assistantMessageId, model: prep.model };
    },
    'chat:compare': async (input, e) => {
      const prep = await bots.prepareCompare(input);
      changed();
      const replies = prep.runs.map((r) => {
        const streamId = crypto.randomUUID();
        void r
          .run((onChunk) => runStream(providers, streamId, [{ providerId: r.providerId, request: r.request }], e.sender, { onChunk, conversationId: input.conversationId, messageId: r.assistantMessageId }))
          .finally(afterReply);
        return { assistantMessageId: r.assistantMessageId, model: r.model, streamId };
      });
      return { userMessageId: prep.userMessageId, replies };
    },
    'compare:pick': ({ winner, contenders }) => void bots.recordPick(winner, contenders),
    'compare:leaderboard': () => bots.leaderboard(),
  };
  registerIpc(handlers, (c) => !lock.isLocked() || c.startsWith('lock:') || c === 'appearance:get');

  // Scheduled tasks: checked every minute; each run is a new chat in the task's bot, then a notification.
  const taskList = () => (getSetting('scheduledTasks') as ScheduledTask[] | null) ?? [];
  const saveTasks = (list: ScheduledTask[]) => setSetting('scheduledTasks', list);
  /** Create or update a task (Settings → Scheduled tasks, or a bot's schedule_task tool). */
  function upsertTask(input: Omit<ScheduledTask, 'id' | 'lastRun' | 'createdAt'> & { id?: string }): string {
    const id = input.id ?? crypto.randomUUID();
    const old = taskList().find((t) => t.id === id);
    const task: ScheduledTask = { ...input, id, lastRun: old?.lastRun ?? null, createdAt: old?.createdAt ?? Date.now() };
    saveTasks(old ? taskList().map((t) => (t.id === id ? task : t)) : [...taskList(), task]);
    return id;
  }
  async function runTask(task: ScheduledTask): Promise<string> {
    const win = mainWindows()[0];
    if (!win) throw new Error('zer0bot’s window isn’t open'); // retried next minute; the slot stays due
    const { conversationId } = bots.open(task.botId, true);
    bots.renameConversation(conversationId, task.name);
    saveTasks(taskList().map((t) => (t.id === task.id ? { ...t, lastRun: Date.now() } : t)));
    await handlers['chat:send']({ conversationId, text: task.prompt, research: task.research || undefined }, { sender: win.webContents } as IpcMainInvokeEvent);
    return conversationId;
  }
  const taskTimer = setInterval(() => {
    for (const t of dueTasks(taskList(), new Date())) void runTask(t).catch((err: unknown) => console.warn('[tasks]', t.name, err));
  }, 60_000);
  disposers.push(() => clearInterval(taskTimer));

  /** Imports a chat file into `botId` (or the first bot) and returns the new conversation ids. */
  function importFile(path: string, botId?: string): string[] {
    const target = botId ?? bots.list()[0]?.id;
    if (!target) throw new Error('Create a bot first.');
    const { chats, images } = parseImport(readFileSync(path));
    const ids = insertChats(db, target, chats, images, attachments.dir);
    changed();
    return ids;
  }
  /** Double-clicked .zer0bot files (file association) open as a new chat. */
  const openChatFile = (path: string | undefined) => {
    if (!path || lock.isLocked()) return false;
    try {
      const [conversationId] = importFile(path);
      const bot = conversationId ? bots.botOf(conversationId) : null;
      if (bot) sendToMain('navigate', { botId: bot.id, conversationId });
    } catch (err) {
      dialog.showErrorBox("Couldn't open chat", err instanceof Error ? err.message : String(err));
    }
    return true;
  };
  const chatFileArg = (argv: string[]) => argv.slice(1).find((a) => a.toLowerCase().endsWith('.zer0bot'));

  const startHidden = process.argv.includes('--hidden') || desktopSettings.get('startMinimized');
  const newMain = (show = true) => createMainWindow({ show, closeToTray: () => desktopSettings.get('closeToTray') });
  setMainFactory(() => newMain());
  buildMenu({
    newWindow: () => newMain(),
    quickAsk: () => desktop.handleDeepLink('zer0bot://quick'),
    screenshot: () => void desktop.startCapture(),
    clipboard: () => void desktop.askAboutClipboard(),
    zoom: (dir) => {
      const steps = [0.8, 0.9, 1, 1.1, 1.25, 1.4, 1.5];
      const i = steps.findIndex((s) => s >= appearance().scale - 0.001);
      setAppearance({ scale: dir === 0 ? 1 : steps[Math.min(steps.length - 1, Math.max(0, (i < 0 ? 2 : i) + dir))]! });
    },
    lock: lockNow,
  });
  newMain(!startHidden);
  quickWindow(); // pre-warm so the hotkey opens it instantly
  desktop.init();
  if (pendingLink) desktop.handleDeepLink(pendingLink);
  for (const f of pendingFiles.splice(0)) openChatFile(f);
  openChatFile(chatFileArg(process.argv));
  app.on('open-file', (ev, path) => {
    ev.preventDefault();
    openChatFile(path);
  });
  app.on('open-url', (_e, url) => desktop.handleDeepLink(url));
  app.on('second-instance', (_e, argv) => {
    if (!desktop.handleDeepLink(findDeepLink(argv)) && !openChatFile(chatFileArg(argv))) showMain();
  });
  app.on('activate', () => {
    if (!mainWindows().length) newMain();
    else showMain();
  });
});

app.on('will-quit', () => {
  // Free GPU memory promptly; the OS would reclaim it anyway.
  void engineRef?.dispose();
  for (const d of disposers) {
    try {
      d();
    } catch (err) {
      console.warn('[quit] cleanup failed', err);
    }
  }
  // A native library or child process can keep a quitting app alive with no window, which also blocks
  // "install update on quit" (the installer waits for zer0bot to exit). Make sure it really exits.
  setTimeout(() => app.exit(0), 4000);
});

/** knowledge_search: lets an agent search the bot's files with its own queries. */
function knowledgeTool(k: Knowledge, owners: string[]): Tool<{ query: string }> {
  return {
    name: 'knowledge_search',
    title: 'Search this bot’s files',
    risk: 'none',
    description: "Search the files attached to this bot and this chat's project (documents, notes, code). Returns the most relevant excerpts with file names and pages.",
    parameters: { type: 'object', properties: { query: { type: 'string' } }, required: ['query'] },
    async run({ query }) {
      const ctx = knowledgeContext(await k.search(owners, String(query), 8));
      return ctx ? { content: ctx.text, citations: ctx.citations } : { content: 'Nothing relevant found in the attached files.' };
    },
  };
}

app.on('window-all-closed', () => {
  if (!isMac) app.quit();
});
