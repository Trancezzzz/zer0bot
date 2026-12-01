import { useState } from 'react';
import { Check, ChevronDown, ExternalLink, LogIn, ShieldCheck } from 'lucide-react';
import type { ProviderSummary } from '@zer0bot/core';
import { api } from './api';
import { ProviderCard } from './SettingsDialog';

/** Shown first; the rest sit behind "Show more". */
const POPULAR = ['anthropic', 'openai', 'gemini', 'openrouter', 'xai', 'mistral'];
const BLURB: Record<string, string> = {
  anthropic: 'Claude models',
  openai: 'GPT models',
  gemini: 'Gemini models',
  openrouter: 'Hundreds of models',
  xai: 'Grok models',
  mistral: 'Mistral and Codestral',
  groq: 'Very fast open models',
  deepseek: 'Chat and reasoning',
  together: 'Open models at scale',
  fireworks: 'Fast open-model hosting',
  cohere: 'Command models',
  perplexity: 'Answers with sources',
  azure: 'Your Azure deployments',
};

const initials = (name: string) => {
  const words = name.split(/\s+/).filter(Boolean);
  return (words.length > 1 ? words[0]![0]! + words[1]![0]! : name[0]!).toUpperCase();
};
/** A stable, muted hue per provider so tiles are easy to tell apart without borrowing logos. */
const hue = (id: string) => [...id].reduce((h, c) => (h * 31 + c.charCodeAt(0)) % 360, 7);

/** Onboarding's cloud step: pick a provider from a grid, then connect it in one focused panel. */
export function CloudProviderPicker({ providers, onChanged }: { providers: ProviderSummary[]; onChanged: () => void }) {
  const cloud = providers.filter((p) => !p.local && !p.custom);
  const ordered = [...cloud].sort((a, b) => rank(a.id) - rank(b.id));
  const [selected, setSelected] = useState<string | null>(null);
  const [showAll, setShowAll] = useState(false);
  const connected = cloud.filter((p) => p.masked).length;
  const visible = showAll ? ordered : ordered.filter((p) => POPULAR.includes(p.id) || p.masked || p.id === selected);
  const hidden = ordered.length - visible.length;
  const current = cloud.find((p) => p.id === selected) ?? null;

  return (
    <section className="flex flex-col gap-4" aria-labelledby="cloud-heading">
      <div className="flex items-end justify-between gap-4">
        <div>
          <h2 id="cloud-heading" className="text-sm font-semibold">Cloud providers</h2>
          <p className="text-xs text-muted">Pick one to connect. You can add more any time in Settings.</p>
        </div>
        <span role="status" className={`shrink-0 rounded-full px-2.5 py-1 text-xs ${connected ? 'bg-accent/15 text-accent' : 'bg-surface-2 text-muted'}`}>
          {connected ? `${connected} connected` : 'None connected yet'}
        </span>
      </div>

      <ul className="grid grid-cols-2 gap-2.5 sm:grid-cols-3" aria-label="Cloud providers">
        {visible.map((p) => {
          const on = p.id === selected;
          return (
            <li key={p.id}>
              <button
                type="button"
                aria-expanded={on}
                aria-controls="cloud-connect"
                onClick={() => setSelected(on ? null : p.id)}
                className={`z-press group flex h-full w-full items-start gap-3 rounded-2xl border p-3 text-left transition-colors duration-150 ${
                  on ? 'border-accent bg-surface-2' : 'border-border hover:border-muted/60 hover:bg-surface'
                }`}
              >
                <span
                  aria-hidden="true"
                  className="flex h-9 w-9 shrink-0 items-center justify-center rounded-xl text-xs font-semibold text-fg"
                  style={{ background: `color-mix(in oklab, hsl(${hue(p.id)} 55% 50%) 28%, var(--z-surface-2))` }}
                >
                  {initials(p.displayName)}
                </span>
                <span className="flex min-w-0 flex-1 flex-col">
                  <span className="flex items-center gap-1.5 text-sm font-semibold">
                    <span className="truncate">{p.displayName}</span>
                    {p.masked && <Check size={14} className="shrink-0 text-accent" aria-label="Connected" />}
                  </span>
                  <span className="truncate text-xs text-muted">{p.masked ? 'Connected' : (BLURB[p.id] ?? 'OpenAI-compatible API')}</span>
                </span>
              </button>
            </li>
          );
        })}
      </ul>

      {hidden > 0 && (
        <button type="button" onClick={() => setShowAll(true)} className="flex w-fit items-center gap-1 text-xs text-muted hover:text-fg">
          <ChevronDown size={13} aria-hidden="true" /> Show {hidden} more
        </button>
      )}

      {current && (
        <div id="cloud-connect" className="z-fade-in flex flex-col gap-3 rounded-2xl border border-border bg-surface p-4">
          <div className="flex items-center justify-between gap-3">
            <h3 className="text-sm font-semibold">Connect {current.displayName}</h3>
            {current.keyUrl && !current.masked && (
              <button
                type="button"
                onClick={() => void api.invoke('providers:openKeyPage', { providerId: current.id })}
                className="flex items-center gap-1.5 rounded-full border border-border px-3 py-1 text-xs hover:border-accent"
              >
                Get an API key <ExternalLink size={12} aria-hidden="true" />
              </button>
            )}
          </div>
          {!current.masked && (
            <ol className="flex flex-col gap-1.5 text-xs text-muted">
              {current.oauth ? (
                <li className="flex items-center gap-2"><LogIn size={13} aria-hidden="true" /> Sign in with your {current.displayName} account (opens your browser), or paste a key below.</li>
              ) : (
                <>
                  <li className="flex items-center gap-2"><span className="flex h-4 w-4 items-center justify-center rounded-full bg-surface-2 text-[0.625rem] text-fg">1</span> Create a key on the {current.displayName} website (opens your browser).</li>
                  <li className="flex items-center gap-2"><span className="flex h-4 w-4 items-center justify-center rounded-full bg-surface-2 text-[0.625rem] text-fg">2</span> Paste it here. zer0bot checks it and lists the models it unlocks.</li>
                </>
              )}
            </ol>
          )}
          <ProviderCard key={current.id} provider={current} onChanged={onChanged} bare />
        </div>
      )}

      <p className="flex items-center gap-1.5 text-xs text-muted">
        <ShieldCheck size={13} aria-hidden="true" className="shrink-0" />
        Keys are encrypted by your operating system and only ever sent to that provider.
      </p>
    </section>
  );
}

function rank(id: string) {
  const i = POPULAR.indexOf(id);
  return i === -1 ? POPULAR.length : i;
}
