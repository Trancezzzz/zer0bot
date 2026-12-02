import { useState } from 'react';
import { Check, ExternalLink, LogIn, Search, ShieldCheck, Unplug } from 'lucide-react';
import type { ProviderSummary } from '@zer0bot/core';
import { api } from './api';
import { Dialog, inputClass } from './Dialog';
import { ProviderCard } from './SettingsDialog';

/** Shown under "Popular"; the rest under "More providers". */
const POPULAR = ['anthropic', 'openai', 'gemini', 'openrouter', 'xai', 'mistral'];
const BLURB: Record<string, string> = {
  anthropic: 'Claude models',
  openai: 'GPT models',
  gemini: 'Gemini models',
  openrouter: 'Hundreds of models, one key',
  xai: 'Grok models',
  mistral: 'Mistral and Codestral',
  groq: 'Very fast open models',
  deepseek: 'Chat and reasoning, low cost',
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

function Monogram({ p, size = 36 }: { p: ProviderSummary; size?: number }) {
  return (
    <span
      aria-hidden="true"
      className="flex shrink-0 items-center justify-center rounded-xl text-xs font-semibold text-fg"
      style={{ width: size, height: size, background: `color-mix(in oklab, hsl(${hue(p.id)} 55% 50%) 28%, var(--z-surface-2))` }}
    >
      {initials(p.displayName)}
    </span>
  );
}

/**
 * Cloud providers as searchable, grouped tiles (Connected, Popular, More). A tile opens a focused
 * dialog to connect: get a key, paste it, and zer0bot tests it. Used in onboarding and Settings.
 */
export function CloudProviderPicker({ providers, onChanged }: { providers: ProviderSummary[]; onChanged: () => void }) {
  const cloud = providers.filter((p) => !p.local && !p.custom);
  const [query, setQuery] = useState('');
  const [selected, setSelected] = useState<string | null>(null);
  const q = query.trim().toLowerCase();
  const matches = cloud.filter((p) => !q || `${p.displayName} ${BLURB[p.id] ?? ''}`.toLowerCase().includes(q));
  const byRank = (a: ProviderSummary, b: ProviderSummary) => rank(a.id) - rank(b.id) || a.displayName.localeCompare(b.displayName);
  const groups = [
    { title: 'Connected', items: matches.filter((p) => p.masked).sort(byRank) },
    { title: 'Popular', items: matches.filter((p) => !p.masked && POPULAR.includes(p.id)).sort(byRank) },
    { title: 'More providers', items: matches.filter((p) => !p.masked && !POPULAR.includes(p.id)).sort(byRank) },
  ].filter((g) => g.items.length);
  const connected = cloud.filter((p) => p.masked).length;
  const current = cloud.find((p) => p.id === selected) ?? null;

  return (
    <section className="flex flex-col gap-4" aria-labelledby="cloud-heading">
      <div className="flex flex-wrap items-end justify-between gap-3">
        <div>
          <h2 id="cloud-heading" className="text-sm font-semibold">Cloud providers</h2>
          <p className="text-xs text-muted">Bring your own API key. Connect as many as you like and switch models any time.</p>
        </div>
        <span role="status" className={`shrink-0 rounded-full px-2.5 py-1 text-xs ${connected ? 'bg-accent/15 text-accent' : 'bg-surface-2 text-muted'}`}>
          {connected ? `${connected} connected` : 'None connected yet'}
        </span>
      </div>

      <label className="relative block">
        <Search size={14} className="pointer-events-none absolute left-3 top-1/2 -translate-y-1/2 text-muted" aria-hidden="true" />
        <input value={query} onChange={(e) => setQuery(e.target.value)} placeholder="Search providers" aria-label="Search providers" className={`${inputClass} pl-9`} />
      </label>

      {groups.map((g) => (
        <div key={g.title} className="flex flex-col gap-2">
          <h3 className="text-[0.6875rem] font-semibold uppercase tracking-wide text-muted">{g.title}</h3>
          <ul className="grid grid-cols-1 gap-2 sm:grid-cols-2" aria-label={g.title}>
            {g.items.map((p) => (
              <li key={p.id}>
                <button
                  type="button"
                  aria-haspopup="dialog"
                  onClick={() => setSelected(p.id)}
                  className="z-press flex h-full w-full items-center gap-3 rounded-2xl border border-border p-3 text-left transition-colors duration-150 hover:border-muted/60 hover:bg-surface"
                >
                  <Monogram p={p} />
                  <span className="flex min-w-0 flex-1 flex-col">
                    <span className="flex items-center gap-1.5 text-sm font-semibold">
                      <span className="truncate">{p.displayName}</span>
                      {p.masked && <Check size={14} className="shrink-0 text-accent" aria-label="Connected" />}
                    </span>
                    <span className="truncate text-xs text-muted">{p.masked ? `Connected · ${p.masked}` : (BLURB[p.id] ?? 'OpenAI-compatible API')}</span>
                  </span>
                  <span className={`shrink-0 rounded-full px-2 py-0.5 text-[0.6875rem] ${p.masked ? 'text-muted' : 'bg-surface-2 text-fg'}`}>{p.masked ? 'Manage' : 'Connect'}</span>
                </button>
              </li>
            ))}
          </ul>
        </div>
      ))}
      {!groups.length && <p className="text-sm text-muted">No provider matches “{query}”. For any OpenAI-compatible service, use a custom endpoint in Settings → Providers.</p>}

      <p className="flex items-center gap-1.5 text-xs text-muted">
        <ShieldCheck size={13} aria-hidden="true" className="shrink-0" />
        Keys are encrypted by your operating system and only ever sent to that provider.
      </p>

      {current && <ConnectDialog p={current} onChanged={onChanged} onClose={() => setSelected(null)} />}
    </section>
  );
}

function ConnectDialog({ p, onChanged, onClose }: { p: ProviderSummary; onChanged: () => void; onClose: () => void }) {
  const [confirm, setConfirm] = useState(false);
  return (
    <Dialog title={p.masked ? p.displayName : `Connect ${p.displayName}`} onClose={onClose}>
      <div className="flex flex-col gap-4">
        <div className="flex items-center gap-3">
          <Monogram p={p} size={44} />
          <div className="min-w-0 flex-1">
            <p className="text-sm font-semibold">{p.displayName}</p>
            <p className="text-xs text-muted">{BLURB[p.id] ?? 'OpenAI-compatible API'}</p>
          </div>
          {p.keyUrl && (
            <button
              type="button"
              onClick={() => void api.invoke('providers:openKeyPage', { providerId: p.id })}
              className="flex shrink-0 items-center gap-1.5 rounded-full border border-border px-3 py-1.5 text-xs hover:border-accent"
            >
              {p.masked ? 'Manage keys' : 'Get an API key'} <ExternalLink size={12} aria-hidden="true" />
            </button>
          )}
        </div>
        {!p.masked && (
          <ol className="flex flex-col gap-1.5 text-xs text-muted">
            {p.oauth ? (
              <li className="flex items-center gap-2"><LogIn size={13} aria-hidden="true" /> Sign in with your {p.displayName} account (opens your browser), or paste a key below.</li>
            ) : (
              <>
                <li className="flex items-center gap-2"><span className="flex h-4 w-4 items-center justify-center rounded-full bg-surface-2 text-[0.625rem] text-fg">1</span> Create a key on the {p.displayName} website (opens your browser).</li>
                <li className="flex items-center gap-2"><span className="flex h-4 w-4 items-center justify-center rounded-full bg-surface-2 text-[0.625rem] text-fg">2</span> Paste it below. zer0bot checks it and lists the models it unlocks.</li>
              </>
            )}
          </ol>
        )}
        <ProviderCard key={p.id} provider={p} onChanged={onChanged} bare />
        <div className="flex items-center justify-between gap-2 border-t border-border pt-3">
          {p.masked ? (
            <button
              type="button"
              onClick={() => (confirm ? void api.invoke('secrets:delete', { providerId: p.id }).then(() => (onChanged(), onClose())) : setConfirm(true))}
              className="flex items-center gap-1.5 rounded-full px-3 py-1.5 text-xs text-red-400 hover:bg-red-500/10"
            >
              <Unplug size={13} aria-hidden="true" /> {confirm ? 'Click again to remove the key' : 'Disconnect'}
            </button>
          ) : (
            <span />
          )}
          <button type="button" onClick={onClose} className="rounded-full bg-fg px-4 py-2 text-sm font-semibold text-bg">
            Done
          </button>
        </div>
      </div>
    </Dialog>
  );
}

function rank(id: string) {
  const i = POPULAR.indexOf(id);
  return i === -1 ? POPULAR.length : i;
}
