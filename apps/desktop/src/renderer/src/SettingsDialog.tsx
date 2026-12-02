import { useEffect, useState } from 'react';
import { CheckCircle2, Cloud, Cpu, ExternalLink, FolderOpen, Loader2, LogIn, Palette, Settings2, Wrench, XCircle, Brain, ChartColumn, DatabaseBackup, UserRound, CalendarClock } from 'lucide-react';
import { AccountSettings } from './AccountSettings';
import { TasksSettings } from './TasksSettings';
import { CloudProviderPicker } from './CloudProviderPicker';
import { LocationSettings } from './LocationSettings';
import { AboutSettings } from './AboutSettings';
import { DataSettings } from './DataSettings';
import { LocalApiSettings } from './LocalApiSettings';
import { LockSettings } from './LockScreen';
import { MediaSettings } from './Voice';
import { AppearanceSettings, Segmented } from './AppearanceSettings';
import { LocalModels } from './LocalModels';
import { MemorySettings, UsageSettings } from './MemoryUsage';
import { Skeleton } from './Ring';
import { ToolsSettings } from './Tools';
import type { BotSummary, DesktopSettings, ModelGroup, ProviderSummary } from '@zer0bot/core';
import { HotkeyRecorder } from './HotkeyRecorder';
import { api } from './api';
import { Dialog, Field, inputClass, Toggle } from './Dialog';

type TestState = { state: 'idle' } | { state: 'testing' } | { state: 'ok'; models: number } | { state: 'fail'; error: string };

export type SettingsTab = 'general' | 'appearance' | 'providers' | 'local' | 'tools' | 'memory' | 'usage' | 'data' | 'account' | 'tasks';
const TABS: { id: SettingsTab; label: string; Icon: typeof Settings2 }[] = [
  { id: 'general', label: 'General', Icon: Settings2 },
  { id: 'account', label: 'Account & sync', Icon: UserRound },
  { id: 'appearance', label: 'Appearance', Icon: Palette },
  { id: 'providers', label: 'Providers', Icon: Cloud },
  { id: 'local', label: 'Local models', Icon: Cpu },
  { id: 'tools', label: 'Tools', Icon: Wrench },
  { id: 'tasks', label: 'Scheduled tasks', Icon: CalendarClock },
  { id: 'memory', label: 'Memory', Icon: Brain },
  { id: 'usage', label: 'Usage', Icon: ChartColumn },
  { id: 'data', label: 'Data & backup', Icon: DatabaseBackup },
];

export function SettingsDialog({
  models,
  onClose,
  onChanged,
  initialTab = 'general',
  bot = null,
}: {
  bot?: BotSummary | null;
  models: ModelGroup[];
  onClose: () => void;
  onChanged: () => void;
  initialTab?: SettingsTab;
}) {
  const [tab, setTab] = useState<SettingsTab>(initialTab);
  const [providers, setProviders] = useState<ProviderSummary[] | null>(null);
  const [defaultModel, setDefaultModel] = useState('');
  const [desktop, setDesktop] = useState<DesktopSettings | null>(null);
  const [accounts, setAccounts] = useState(false);

  const load = () => void api.invoke('providers:list').then(setProviders);
  useEffect(() => {
    load();
    void api.invoke('settings:get', { key: 'defaultModel' }).then((v) => setDefaultModel(typeof v === 'string' ? v : ''));
    void api.invoke('desktop:get').then(setDesktop);
    void api.invoke('account:status').then((a) => setAccounts(a.configured));
  }, []);
  const tabs = TABS.filter((t) => t.id !== 'account' || accounts); // hidden in builds without an account server

  const changed = () => {
    load();
    onChanged();
  };

  const all = providers ?? [];
  const local = all.filter((p) => p.local && !p.custom && p.id !== 'builtin');
  const custom = all.filter((p) => p.custom);

  return (
    <Dialog title="Settings" onClose={onClose} xl bare>
      <div
        role="tablist"
        aria-label="Settings sections"
        aria-orientation="vertical"
        className="z-scroll flex w-48 shrink-0 flex-col gap-0.5 overflow-y-auto border-r border-border bg-bg/40 p-2"
        onKeyDown={(e) => {
          if (e.key !== 'ArrowDown' && e.key !== 'ArrowUp') return;
          e.preventDefault();
          const i = tabs.findIndex((t) => t.id === tab);
          const next = tabs[(i + (e.key === 'ArrowDown' ? 1 : tabs.length - 1)) % tabs.length]!.id;
          setTab(next);
          document.getElementById(`tab-${next}`)?.focus();
        }}
      >
        {tabs.map(({ id, label, Icon }) => (
          <button
            key={id}
            type="button"
            role="tab"
            id={`tab-${id}`}
            aria-selected={tab === id}
            aria-controls={`panel-${id}`}
            tabIndex={tab === id ? 0 : -1}
            onClick={() => setTab(id)}
            className={`flex items-center gap-2.5 rounded-xl px-3 py-2 text-left text-sm transition-all duration-200 ${
              tab === id ? 'bg-surface-2 text-fg shadow-[inset_0_0_0_1px_var(--z-border)]' : 'text-muted hover:bg-surface-2/50 hover:text-fg'
            }`}
          >
            <Icon size={15} aria-hidden="true" className={tab === id ? 'text-accent' : ''} /> {label}
          </button>
        ))}
      </div>
      <div className="z-scroll min-w-0 flex-1 overflow-y-auto px-6 py-5">
      {tab === 'appearance' && (
        <div role="tabpanel" id="panel-appearance" aria-labelledby="tab-appearance" className="z-fade-in">
          <AppearanceSettings />
        </div>
      )}

      {tab === 'tasks' && (
        <div role="tabpanel" id="panel-tasks" aria-labelledby="tab-tasks" className="z-fade-in">
          <TasksSettings />
        </div>
      )}

      {tab === 'account' && (
        <div role="tabpanel" id="panel-account" aria-labelledby="tab-account" className="z-fade-in">
          <AccountSettings />
        </div>
      )}

      {tab === 'data' && (
        <div role="tabpanel" id="panel-data" aria-labelledby="tab-data" className="z-fade-in">
          <DataSettings bot={bot} onImported={onChanged} />
        </div>
      )}

      {tab === 'memory' && (
        <div role="tabpanel" id="panel-memory" aria-labelledby="tab-memory" className="z-fade-in">
          <MemorySettings />
        </div>
      )}

      {tab === 'usage' && (
        <div role="tabpanel" id="panel-usage" aria-labelledby="tab-usage" className="z-fade-in">
          <UsageSettings />
        </div>
      )}

      {tab === 'tools' && (
        <div role="tabpanel" id="panel-tools" aria-labelledby="tab-tools" className="z-fade-in">
          <ToolsSettings />
        </div>
      )}

      {tab === 'local' && (
        <div role="tabpanel" id="panel-local" aria-labelledby="tab-local" className="z-fade-in">
          <LocalModels />
        </div>
      )}

      {tab === 'general' && (
      <div role="tabpanel" id="panel-general" aria-labelledby="tab-general" className="z-fade-in flex flex-col gap-6">
        {desktop && <AnswerSettings desktop={desktop} onChange={setDesktop} />}
        <LocationSettings />
        {desktop && (
          <section className="flex flex-col gap-3">
            <h3 className="text-sm font-semibold">Desktop</h3>
            <div className="flex items-center justify-between gap-4">
              <div>
                <p className="text-sm">Quick Ask hotkey</p>
                <p className="text-xs text-muted">Opens a floating prompt over any app.</p>
              </div>
              <HotkeyRecorder value={desktop.quickAskHotkey} onChange={(v) => setDesktop({ ...desktop, quickAskHotkey: v })} />
            </div>
            {(
              [
                ['launchAtLogin', 'Launch at login', 'Start zer0bot when you sign in.'],
                ['startMinimized', 'Start minimised to tray', 'Open in the background, ready for Quick Ask.'],
                ['closeToTray', 'Keep running in the tray', 'Closing the window hides it instead of quitting.'],
                ['notifications', 'Notifications', 'Tell me when a reply finishes while zer0bot is in the background.'],
                ['spellcheck', 'Spell check', 'Underline misspellings while you type.'],
                ['autoUpdate', 'Check for updates automatically', 'Look for new versions in the background and download them. You can always check from About below.'],
                ['installOnQuit', 'Install updates when I quit', 'A downloaded update installs the next time you quit, even if you chose Later.'],
              ] as const
            ).map(([key, label, hint]) => (
              <Toggle
                key={key}
                label={label}
                hint={hint}
                checked={desktop[key]}
                onChange={(v) => {
                  setDesktop({ ...desktop, [key]: v });
                  void api.invoke('settings:set', { key, value: v });
                }}
              />
            ))}
            <button type="button" onClick={() => void api.invoke('app:openDataFolder')} className="flex w-fit items-center gap-2 text-xs text-muted hover:text-fg">
              <FolderOpen size={13} aria-hidden="true" /> Open data folder
            </button>
          </section>
        )}

        <MediaSettings />

        <LockSettings />

        <LocalApiSettings />

        <AboutSettings />

        <section className="flex flex-col gap-2">
          <h3 className="text-sm font-semibold">Default model</h3>
          <select
            aria-label="Default model"
            value={defaultModel}
            onChange={(e) => {
              setDefaultModel(e.target.value);
              void api.invoke('settings:set', { key: 'defaultModel', value: e.target.value || null });
            }}
            className={inputClass}
          >
            <option value="">First available</option>
            {models.map((g) => (
              <optgroup key={g.providerId} label={g.providerName}>
                {g.models.map((m) => (
                  <option key={m.id} value={`${g.providerId}/${m.id}`}>{m.displayName}</option>
                ))}
              </optgroup>
            ))}
          </select>
        </section>
      </div>
      )}

      {tab === 'providers' && (
      <div role="tabpanel" id="panel-providers" aria-labelledby="tab-providers" className="z-fade-in flex flex-col gap-6">
        {providers === null ? (
          <div className="grid gap-2 sm:grid-cols-2">{[0, 1, 2, 3].map((i) => <Skeleton key={i} className="h-16 rounded-2xl" />)}</div>
        ) : (
          <CloudProviderPicker providers={providers} onChanged={changed} />
        )}

        <section className="flex flex-col gap-2">
          <h3 className="text-sm font-semibold">Local servers</h3>
          <p className="text-xs text-muted">Ollama, LM Studio and friends keep every message on your machine. Start one, then press Test. To run models inside zer0bot itself, use Local models.</p>
          {local.map((p) => <ProviderCard key={p.id} provider={p} onChanged={changed} />)}
        </section>

        <section className="flex flex-col gap-2">
          <h3 className="text-sm font-semibold">Custom endpoint</h3>
          <p className="text-xs text-muted">Any OpenAI-compatible server: a proxy, a gateway, or a model server on another machine.</p>
          {custom.map((p) => <ProviderCard key={p.id} provider={p} onChanged={changed} />)}
          <CustomEndpointForm onAdded={changed} />
        </section>
      </div>
      )}
      </div>
    </Dialog>
  );
}

/** `bare`: no frame or title row, for embedding in a panel that already names the provider. */
export function ProviderCard({ provider: p, onChanged, bare = false }: { provider: ProviderSummary; onChanged: () => void; bare?: boolean }) {
  const [key, setKey] = useState('');
  const [baseUrl, setBaseUrl] = useState(p.baseUrl ?? '');
  const [test, setTest] = useState<TestState>({ state: 'idle' });
  const needsKey = p.authMethods.includes('api_key');
  // Cloud services you point at your own resource (Azure) need an endpoint alongside the key.
  const needsEndpoint = needsKey && p.authMethods.includes('custom_base_url') && !p.custom;
  const [models, setModels] = useState(p.modelIds.join(', '));
  const [signingIn, setSigningIn] = useState(false);
  const id = `prov-${p.id}`;

  async function runTest() {
    setTest({ state: 'testing' });
    const r = await api.invoke('providers:test', { providerId: p.id });
    setTest(r.ok ? { state: 'ok', models: r.models } : { state: 'fail', error: r.error ?? 'Failed' });
    onChanged();
  }

  async function saveKey(e: React.FormEvent) {
    e.preventDefault();
    if (!key.trim()) return;
    try {
      await api.invoke('secrets:set', { providerId: p.id, secret: key.trim() });
      setKey('');
      await runTest();
    } catch (err) {
      setTest({ state: 'fail', error: err instanceof Error ? err.message : String(err) });
    }
  }

  async function saveUrl() {
    try {
      await api.invoke('providers:configure', { providerId: p.id, baseUrl: baseUrl.trim() || null });
      await runTest();
    } catch {
      setTest({ state: 'fail', error: 'Enter a full URL, e.g. http://127.0.0.1:11434' });
    }
  }

  async function saveAdvanced() {
    try {
      const modelIds = models.split(/[,\n]/).map((m) => m.trim()).filter(Boolean);
      await api.invoke('providers:configure', { providerId: p.id, baseUrl: baseUrl.trim() || null, modelIds });
      await runTest();
    } catch {
      setTest({ state: 'fail', error: 'Check the URL (it must start with https:// or http://)' });
    }
  }

  async function signIn() {
    setSigningIn(true);
    try {
      await api.invoke('providers:oauth', { providerId: p.id });
      await runTest();
    } catch (err) {
      setTest({ state: 'fail', error: err instanceof Error ? err.message.replace(/^Error invoking remote method '[^']+': (Error: )?/, '') : String(err) });
    } finally {
      setSigningIn(false);
    }
  }

  return (
    <div className={bare ? 'flex flex-col gap-3' : 'flex flex-col gap-3 rounded-xl border border-border bg-surface-2 p-3'}>
      <div className={`flex items-center gap-2 ${bare && !p.masked && test.state === 'idle' ? 'hidden' : ''}`}>
        {!bare && <span className="text-sm font-semibold">{p.displayName}</span>}
        {p.masked && <span className="rounded-full bg-surface px-2 py-0.5 font-mono text-[0.6875rem] text-muted">{p.masked}</span>}
        <span className="flex-1" />
        <TestBadge t={test} />
        {p.custom && (
          <button type="button" onClick={() => void api.invoke('providers:remove', { providerId: p.id }).then(onChanged)} className="text-xs text-muted hover:text-red-400">
            Remove
          </button>
        )}
        {p.keyUrl && !bare && (
          <button type="button" onClick={() => void api.invoke('providers:openKeyPage', { providerId: p.id })} className="flex items-center gap-1 text-xs text-muted hover:text-fg">
            Get key <ExternalLink size={11} />
          </button>
        )}
      </div>
      {p.oauth && !p.masked && (
        <button
          type="button"
          onClick={() => void signIn()}
          disabled={signingIn}
          className="z-press flex w-fit items-center gap-2 rounded-xl bg-accent px-3.5 py-2 text-sm font-semibold text-on-accent disabled:opacity-60"
        >
          {signingIn ? <Loader2 size={14} className="animate-spin" aria-hidden="true" /> : <LogIn size={14} aria-hidden="true" />}
          {signingIn ? 'Finish signing in in your browser…' : `Sign in with ${p.displayName}`}
        </button>
      )}
      {needsEndpoint && (
        <Field label="Endpoint" htmlFor={`${id}-endpoint`}>
          <input
            id={`${id}-endpoint`}
            value={baseUrl}
            onChange={(e) => setBaseUrl(e.target.value)}
            onBlur={() => baseUrl.trim() !== (p.baseUrl ?? '') && void saveAdvanced()}
            placeholder="https://my-resource.openai.azure.com"
            className={inputClass}
          />
        </Field>
      )}
      {needsKey ? (
        <form onSubmit={(e) => void saveKey(e)} className="flex gap-2">
          <label htmlFor={id} className="sr-only">{p.displayName} API key</label>
          <input id={id} type="password" autoComplete="off" autoFocus={bare} value={key} onChange={(e) => setKey(e.target.value)} placeholder={p.masked ? 'Replace key…' : 'Paste API key'} className={inputClass} />
          <button type="submit" disabled={!key.trim()} className="shrink-0 rounded-xl bg-fg px-3 text-sm font-semibold text-bg disabled:opacity-30">Save</button>
          {p.masked && (
            <button type="button" onClick={() => void api.invoke('secrets:delete', { providerId: p.id }).then(onChanged)} className="shrink-0 rounded-xl px-3 text-sm text-muted hover:text-red-400">
              Remove
            </button>
          )}
        </form>
      ) : (
        <div className="flex items-end gap-2">
          <Field label="Server URL" htmlFor={id}>
            <input id={id} value={baseUrl} onChange={(e) => setBaseUrl(e.target.value)} placeholder="Default" className={inputClass} />
          </Field>
          <button type="button" onClick={() => void saveUrl()} className="shrink-0 rounded-xl border border-border px-3 py-2 text-sm hover:bg-surface">
            Test
          </button>
        </div>
      )}
      {needsKey && (
        <details className="group text-xs text-muted" open={needsEndpoint && !p.modelIds.length}>
          <summary className="cursor-pointer select-none hover:text-fg">{needsEndpoint ? 'Deployments' : 'Advanced'}</summary>
          <div className="mt-2 flex flex-col gap-2">
            {!needsEndpoint && (
              <Field label="Base URL override (proxy or gateway)" htmlFor={`${id}-url`}>
                <input id={`${id}-url`} value={baseUrl} onChange={(e) => setBaseUrl(e.target.value)} placeholder="Default" className={inputClass} />
              </Field>
            )}
            <Field
              label={needsEndpoint ? 'Deployment names' : 'Models (optional)'}
              htmlFor={`${id}-models`}
              hint={needsEndpoint ? 'Comma-separated, as named in Azure AI Foundry.' : 'Comma-separated. Leave empty to list models automatically.'}
            >
              <input id={`${id}-models`} value={models} onChange={(e) => setModels(e.target.value)} placeholder={needsEndpoint ? 'gpt-4o, gpt-4o-mini' : ''} className={inputClass} />
            </Field>
            <button type="button" onClick={() => void saveAdvanced()} className="w-fit rounded-xl border border-border px-3 py-1.5 text-sm text-fg hover:bg-surface">
              Save and test
            </button>
          </div>
        </details>
      )}
    </div>
  );
}

function TestBadge({ t }: { t: TestState }) {
  if (t.state === 'testing') return <Loader2 size={14} className="animate-spin text-muted" aria-label="Testing" />;
  if (t.state === 'ok') return <span className="flex items-center gap-1 text-xs text-green-400"><CheckCircle2 size={13} /> {t.models} models</span>;
  if (t.state === 'fail') return <span className="flex max-w-64 items-center gap-1 truncate text-xs text-red-400" title={t.error}><XCircle size={13} /> {t.error}</span>;
  return null;
}

function CustomEndpointForm({ onAdded }: { onAdded: () => void }) {
  const [name, setName] = useState('');
  const [url, setUrl] = useState('');
  const [key, setKey] = useState('');
  const [local, setLocal] = useState(false);
  const [error, setError] = useState<string | null>(null);

  async function add(e: React.FormEvent) {
    e.preventDefault();
    setError(null);
    try {
      const { id } = await api.invoke('providers:addCustom', { displayName: name.trim(), baseUrl: url.trim(), local });
      if (key.trim()) await api.invoke('secrets:set', { providerId: id, secret: key.trim() });
      setName('');
      setUrl('');
      setKey('');
      onAdded();
    } catch (err) {
      setError(err instanceof Error ? err.message.replace(/^Error invoking remote method '[^']+': (Error: )?/, '') : String(err));
    }
  }

  return (
    <form onSubmit={(e) => void add(e)} className="flex flex-col gap-3 rounded-xl border border-dashed border-border p-3">
      <div className="grid grid-cols-2 gap-2">
        <Field label="Name" htmlFor="custom-name">
          <input id="custom-name" required value={name} onChange={(e) => setName(e.target.value)} placeholder="My server" className={inputClass} />
        </Field>
        <Field label="Base URL" htmlFor="custom-url">
          <input id="custom-url" required type="url" value={url} onChange={(e) => setUrl(e.target.value)} placeholder="http://192.168.1.20:8000/v1" className={inputClass} />
        </Field>
      </div>
      <Field label="API key (optional)" htmlFor="custom-key">
        <input id="custom-key" type="password" autoComplete="off" value={key} onChange={(e) => setKey(e.target.value)} className={inputClass} />
      </Field>
      <label className="flex items-center gap-2 text-sm">
        <input type="checkbox" checked={local} onChange={(e) => setLocal(e.target.checked)} className="h-4 w-4 accent-[var(--z-accent)]" />
        Runs on this computer or my own network (treat chats as local-only)
      </label>
      {error && <p role="alert" className="text-sm text-red-400">{error}</p>}
      <button type="submit" className="self-end rounded-full bg-fg px-4 py-2 text-sm font-semibold text-bg">Add endpoint</button>
    </form>
  );
}


/** Settings → General → Answers: how every bot answers, on top of its own instructions. */
function AnswerSettings({ desktop, onChange }: { desktop: DesktopSettings; onChange: (d: DesktopSettings) => void }) {
  const [language, setLanguage] = useState(desktop.replyLanguage);
  const save = <K extends 'answerLength' | 'replyLanguage' | 'autoWebSearch'>(key: K, value: DesktopSettings[K]) => {
    onChange({ ...desktop, [key]: value });
    void api.invoke('settings:set', { key, value } as never);
  };
  return (
    <section aria-labelledby="answers-title" className="flex flex-col gap-3">
      <h3 id="answers-title" className="text-sm font-semibold">Answers</h3>
      <Segmented
        label="Answer length"
        value={desktop.answerLength}
        onChange={(v) => save('answerLength', v)}
        options={[
          { value: 'concise', label: 'Concise' },
          { value: 'balanced', label: 'Balanced' },
          { value: 'detailed', label: 'Detailed' },
        ]}
      />
      <label className="flex items-center justify-between gap-4">
        <span>
          <span className="block text-sm">Reply language</span>
          <span className="block text-xs text-muted">Leave empty to answer in the language you write in.</span>
        </span>
        <input
          value={language}
          onChange={(e) => setLanguage(e.target.value)}
          onBlur={() => language.trim() !== desktop.replyLanguage && save('replyLanguage', language.trim())}
          placeholder="Automatic"
          aria-label="Reply language"
          maxLength={40}
          className={`${inputClass} w-40`}
        />
      </label>
      <Toggle
        label="Search the web for recent things automatically"
        hint="For questions about news, prices, versions or anything that changes, local and older models get fresh web results before they answer."
        checked={desktop.autoWebSearch}
        onChange={(v) => save('autoWebSearch', v)}
      />
    </section>
  );
}
