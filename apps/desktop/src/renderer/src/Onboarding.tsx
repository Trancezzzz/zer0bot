import { useEffect, useRef, useState } from 'react';
import { ArrowRight, Cloud, Laptop, Layers, Loader2, Monitor, Moon, Sun } from 'lucide-react';
import { TAGLINE, type ProviderSummary, type ThemeSetting } from '@zer0bot/core';
import { api } from './api';
import { HotkeyRecorder } from './HotkeyRecorder';
import { Ring } from './Ring';
import { LocalModels } from './LocalModels';
import { ProviderCard } from './SettingsDialog';

type Mode = 'local' | 'cloud' | 'both';
const MODES: { id: Mode; title: string; body: string; Icon: typeof Laptop }[] = [
  { id: 'local', title: 'On this computer', body: 'Private and offline. Download a model, or use Ollama / LM Studio.', Icon: Laptop },
  { id: 'cloud', title: 'With cloud providers', body: 'Bring your own API keys for OpenAI, Anthropic and more.', Icon: Cloud },
  { id: 'both', title: 'Both', body: 'Local for private work, cloud when you want the biggest models.', Icon: Layers },
];
const THEMES: { id: ThemeSetting; label: string; Icon: typeof Sun }[] = [
  { id: 'system', label: 'Follow system', Icon: Monitor },
  { id: 'dark', label: 'Dark', Icon: Moon },
  { id: 'light', label: 'Light', Icon: Sun },
];

/** First-run flow (spec §7): welcome → how to run AI → theme → done. */
export function Onboarding({ onDone }: { onDone: () => void }) {
  const [step, setStep] = useState(0);
  const [mode, setMode] = useState<Mode>('both');
  const [theme, setTheme] = useState<ThemeSetting>('system');
  const [hotkey, setHotkey] = useState('Alt+Space');
  const [providers, setProviders] = useState<ProviderSummary[]>([]);
  const [running, setRunning] = useState<string[] | null>(null);
  const ref = useRef<HTMLDialogElement>(null);

  useEffect(() => {
    ref.current?.showModal();
    void api.invoke('providers:list').then(setProviders);
    void api.invoke('local:detect').then((r) => setRunning(r.running));
    void api.invoke('desktop:get').then((d) => setHotkey(d.quickAskHotkey));
  }, []);

  const finish = async () => {
    await api.invoke('settings:set', { key: 'onboarded', value: true });
    onDone();
  };

  const refresh = () => void api.invoke('providers:list').then(setProviders);
  const showLocal = mode !== 'cloud';
  const showCloud = mode !== 'local';

  return (
    <dialog
      ref={ref}
      aria-labelledby="onboarding-title"
      onCancel={(e) => e.preventDefault()}
      className="m-auto h-full max-h-full w-full max-w-full bg-bg p-0 text-fg backdrop:bg-bg"
    >
      <div className="drag absolute inset-x-0 top-0 h-10" />
      {/* min-h-full + justify-center centres short steps; taller steps grow and scroll from the top. */}
      <div className="h-full overflow-y-auto">
      <div className="mx-auto flex min-h-full max-w-2xl flex-col justify-center gap-8 px-8 py-12">
        {step === 0 && (
          <div className="flex flex-col items-center gap-6 text-center">
            <Ring size={96} pulse />
            <h1 id="onboarding-title" className="text-4xl font-semibold tracking-tight">
              zer<span className="text-accent">0</span>bot
            </h1>
            <p className="text-lg text-muted">{TAGLINE}</p>
            <p className="max-w-md text-sm text-muted">Your chats, keys and files stay on this computer. Let’s connect a model.</p>
            <Primary onClick={() => setStep(1)}>Get started</Primary>
          </div>
        )}

        {step === 1 && (
          <div className="flex flex-col gap-6">
            <h1 id="onboarding-title" className="text-2xl font-semibold">How do you want to run AI?</h1>
            <div className="grid gap-3 sm:grid-cols-3" role="radiogroup" aria-label="How to run AI">
              {MODES.map(({ id, title, body, Icon }) => (
                <button
                  key={id}
                  type="button"
                  role="radio"
                  aria-checked={mode === id}
                  onClick={() => setMode(id)}
                  className={`flex flex-col items-start gap-2 rounded-2xl border p-4 text-left transition-colors duration-150 ${
                    mode === id ? 'border-accent bg-surface-2' : 'border-border hover:bg-surface'
                  }`}
                >
                  <Icon size={20} className={mode === id ? 'text-accent' : 'text-muted'} aria-hidden="true" />
                  <span className="font-semibold">{title}</span>
                  <span className="text-xs text-muted">{body}</span>
                </button>
              ))}
            </div>

            {showLocal && (
              <section className="flex flex-col gap-3">
                <h2 className="text-sm font-semibold">On this computer</h2>
                {running === null ? (
                  <p className="flex items-center gap-2 text-sm text-muted"><Loader2 size={14} className="animate-spin" /> Checking this computer…</p>
                ) : running.length ? (
                  <p className="text-sm text-accent">Found {running.map((id) => providers.find((p) => p.id === id)?.displayName ?? id).join(', ')} running. You’re ready to go, or download a model below.</p>
                ) : (
                  <p className="text-sm text-muted">Download a model to run privately inside zer0bot. It works offline once downloaded.</p>
                )}
                <LocalModels compact />
                <details className="rounded-2xl border border-border px-4 py-3">
                  <summary className="cursor-pointer text-sm text-muted">Already use Ollama or LM Studio?</summary>
                  <div className="mt-3 flex flex-col gap-2">
                    {providers.filter((p) => p.id === 'ollama' || p.id === 'lmstudio').map((p) => <ProviderCard key={p.id} provider={p} onChanged={refresh} />)}
                  </div>
                </details>
              </section>
            )}

            {showCloud && (
              <section className="flex flex-col gap-2">
                <h2 className="text-sm font-semibold">Cloud providers</h2>
                {providers.filter((p) => !p.local).map((p) => <ProviderCard key={p.id} provider={p} onChanged={refresh} />)}
              </section>
            )}

            <div className="flex justify-between">
              <button type="button" onClick={() => setStep(0)} className="text-sm text-muted hover:text-fg">Back</button>
              <Primary onClick={() => setStep(2)}>Continue</Primary>
            </div>
          </div>
        )}

        {step === 2 && (
          <div className="flex flex-col gap-6">
            <h1 id="onboarding-title" className="text-2xl font-semibold">Make it yours</h1>
            <div className="grid grid-cols-3 gap-3" role="radiogroup" aria-label="Theme">
              {THEMES.map(({ id, label, Icon }) => (
                <button
                  key={id}
                  type="button"
                  role="radio"
                  aria-checked={theme === id}
                  onClick={() => {
                    setTheme(id);
                    void api.invoke('settings:set', { key: 'theme', value: id });
                  }}
                  className={`flex flex-col items-center gap-2 rounded-2xl border p-5 transition-colors duration-150 ${
                    theme === id ? 'border-accent bg-surface-2' : 'border-border hover:bg-surface'
                  }`}
                >
                  <Icon size={22} className={theme === id ? 'text-accent' : 'text-muted'} aria-hidden="true" />
                  <span className="text-sm">{label}</span>
                </button>
              ))}
            </div>
            <div className="flex items-center justify-between gap-4 rounded-2xl border border-border p-4">
              <div>
                <p className="text-sm font-semibold">Quick Ask hotkey</p>
                <p className="text-xs text-muted">Press it anywhere to ask zer0bot without leaving what you’re doing.</p>
              </div>
              <HotkeyRecorder value={hotkey} onChange={setHotkey} />
            </div>
            <div className="flex justify-between">
              <button type="button" onClick={() => setStep(1)} className="text-sm text-muted hover:text-fg">Back</button>
              <Primary onClick={() => void finish()}>Start chatting</Primary>
            </div>
          </div>
        )}
      </div>
      </div>
    </dialog>
  );
}

function Primary({ onClick, children }: { onClick: () => void; children: React.ReactNode }) {
  return (
    <button type="button" onClick={onClick} className="no-drag flex items-center gap-2 rounded-full bg-fg px-5 py-2.5 text-sm font-semibold text-bg">
      {children} <ArrowRight size={16} aria-hidden="true" />
    </button>
  );
}
