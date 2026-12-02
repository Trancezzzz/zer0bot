import { useEffect, useMemo, useRef, useState } from 'react';
import { Brain, ChevronDown, DollarSign, Eye, House, Ruler, Search, Star, Wrench, type LucideIcon } from 'lucide-react';
import type { ModelGroup } from '@zer0bot/core';

const RECENT = 'zer0bot.recentModels';
const FAVS = 'zer0bot.favoriteModels';
const readList = (k: string): string[] => {
  try {
    return JSON.parse(localStorage.getItem(k) ?? '[]') as string[];
  } catch {
    return [];
  }
};

/** Subsequence match with a bonus for contiguous runs; null = no match. */
export function fuzzyScore(query: string, text: string): number | null {
  const q = query.toLowerCase().replace(/\s+/g, '');
  const t = text.toLowerCase();
  if (!q) return 0;
  let ti = 0;
  let score = 0;
  let run = 0;
  for (const ch of q) {
    const found = t.indexOf(ch, ti);
    if (found < 0) return null;
    run = found === ti ? run + 1 : 0;
    score += 1 + run * 2 - Math.min(found - ti, 5) * 0.1;
    ti = found + 1;
  }
  return score;
}

interface Entry {
  ref: string;
  name: string;
  provider: string;
  local: boolean;
  vision: boolean;
  tools: boolean;
  reasoning: boolean;
  contextWindow?: number;
  pricing?: { input: number; output: number };
  knowledge?: string;
}

function Badges({ e }: { e: Entry }) {
  const b: [boolean, LucideIcon, string][] = [
    [e.vision, Eye, 'Vision'],
    [e.tools, Wrench, 'Tools'],
    [e.reasoning, Brain, 'Reasoning'],
    [(e.contextWindow ?? 0) >= 200_000, Ruler, `Long context (${Math.round((e.contextWindow ?? 0) / 1000)}K)`],
    [e.local, House, 'Runs locally'],
  ];
  // Price tier from input $ per million tokens: 1–3 dollar signs.
  const tier = e.pricing ? (e.pricing.input <= 0.5 ? 1 : e.pricing.input <= 3 ? 2 : 3) : 0;
  const known = e.knowledge ? new Date(`${e.knowledge}-15`) : null;
  return (
    <span className="flex shrink-0 items-center gap-1.5 text-muted">
      {known && (
        <span
          role="img"
          aria-label={`Knows up to about ${known.toLocaleDateString(undefined, { month: 'long', year: 'numeric' })}`}
          title={`Built-in knowledge up to about ${known.toLocaleDateString(undefined, { month: 'long', year: 'numeric' })}. zer0bot searches the web for anything newer.`}
          className="rounded bg-surface-2 px-1 text-[0.625rem] tabular-nums leading-4"
        >
          {known.toLocaleDateString(undefined, { month: 'short', year: '2-digit' })}
        </span>
      )}
      {b
        .filter(([on]) => on)
        .map(([, Icon, label]) => (
          <span key={label} title={label} className="flex">
            <Icon size={12} role="img" aria-label={label} />
          </span>
        ))}
      {tier > 0 && (
        <span role="img" aria-label={`Price tier ${tier} of 3`} title={`$${e.pricing!.input}/M in · $${e.pricing!.output}/M out`} className="flex">
          {Array.from({ length: tier }, (_, i) => (
            <DollarSign key={i} size={11} className="-mx-[2px]" aria-hidden="true" />
          ))}
        </span>
      )}
    </span>
  );
}

export function ModelPicker({
  models,
  value,
  onChange,
  openSignal,
}: {
  models: ModelGroup[];
  value: string;
  onChange: (ref: string) => void;
  /** Increments when Ctrl+/ fires. */
  openSignal: number;
}) {
  const [open, setOpen] = useState(false);
  const [query, setQuery] = useState('');
  const [active, setActive] = useState(0);
  const [favs, setFavs] = useState(() => readList(FAVS));
  const [seenSignal, setSeenSignal] = useState(openSignal);
  const root = useRef<HTMLDivElement>(null);

  if (openSignal !== seenSignal) {
    setSeenSignal(openSignal);
    setOpen(true);
  }

  const entries: Entry[] = useMemo(
    () =>
      models.flatMap((g) =>
        g.models.map((m) => ({
          ref: `${g.providerId}/${m.id}`,
          name: m.displayName,
          provider: g.providerName,
          local: g.local,
          vision: m.vision,
          tools: m.tools,
          reasoning: m.reasoning,
          contextWindow: m.contextWindow,
          pricing: m.pricing,
          knowledge: m.knowledge,
        })),
      ),
    [models],
  );
  const current = entries.find((e) => e.ref === value);

  const sections = useMemo(() => {
    if (query.trim()) {
      const hits = entries
        .map((e) => ({ e, s: fuzzyScore(query, `${e.name} ${e.provider} ${e.ref}`) }))
        .filter((x): x is { e: Entry; s: number } => x.s !== null)
        .sort((a, b) => b.s - a.s)
        .map((x) => x.e);
      return [{ title: 'Results', items: hits }];
    }
    const byRef = new Map(entries.map((e) => [e.ref, e]));
    const pick = (refs: string[]) => refs.map((r) => byRef.get(r)).filter((e): e is Entry => !!e);
    return [
      { title: 'Favorites', items: pick(favs) },
      { title: 'Recent', items: pick(readList(RECENT)).filter((e) => !favs.includes(e.ref)).slice(0, 4) },
      ...models.map((g) => ({ title: `${g.providerName}${g.error ? ' · unavailable' : ''}`, items: entries.filter((e) => e.ref.startsWith(`${g.providerId}/`)) })),
    ].filter((s) => s.items.length);
  }, [query, entries, favs, models]);
  const flat = sections.flatMap((s) => s.items);

  useEffect(() => {
    if (!open) return;
    const close = (e: MouseEvent) => !root.current?.contains(e.target as Node) && setOpen(false);
    document.addEventListener('mousedown', close);
    return () => document.removeEventListener('mousedown', close);
  }, [open]);

  const choose = (ref: string) => {
    onChange(ref);
    localStorage.setItem(RECENT, JSON.stringify([ref, ...readList(RECENT).filter((r) => r !== ref)].slice(0, 8)));
    setOpen(false);
    setQuery('');
  };

  const toggleFav = (ref: string) => {
    const next = favs.includes(ref) ? favs.filter((f) => f !== ref) : [...favs, ref];
    setFavs(next);
    localStorage.setItem(FAVS, JSON.stringify(next));
  };

  return (
    <div ref={root} className="relative">
      <button
        type="button"
        onClick={() => setOpen((o) => !o)}
        aria-haspopup="listbox"
        aria-expanded={open}
        title="Choose model (Ctrl+/)"
        className="flex max-w-64 items-center gap-1.5 rounded-full py-1.5 pl-3 pr-2 text-xs text-muted transition-colors duration-150 hover:bg-border hover:text-fg"
      >
        <span className="truncate">{current?.name ?? 'Choose model'}</span>
        {current?.local && <House size={12} role="img" aria-label="Local" />}
        <ChevronDown size={12} aria-hidden="true" />
      </button>
      {open && (
        <div className="z-popover absolute bottom-full left-0 z-20 mb-2 w-96 overflow-hidden rounded-2xl border border-border bg-surface/95 shadow-2xl backdrop-blur-xl" style={{ "--z-origin": "bottom left" } as React.CSSProperties}>
          <div className="flex items-center gap-2 border-b border-border px-3 py-2">
            <Search size={14} className="text-muted" aria-hidden="true" />
            <input
              autoFocus
              value={query}
              onChange={(e) => {
                setQuery(e.target.value);
                setActive(0);
              }}
              onKeyDown={(e) => {
                if (e.key === 'ArrowDown') setActive((a) => Math.min(a + 1, flat.length - 1));
                else if (e.key === 'ArrowUp') setActive((a) => Math.max(a - 1, 0));
                else if (e.key === 'Enter' && flat[active]) choose(flat[active].ref);
                else if (e.key === 'Escape') setOpen(false);
                else return;
                e.preventDefault();
              }}
              placeholder="Search models"
              aria-label="Search models"
              aria-controls="model-list"
              aria-activedescendant={flat[active] ? `model-${active}` : undefined}
              className="w-full bg-transparent text-sm outline-none placeholder:text-muted"
            />
          </div>
          <ul id="model-list" role="listbox" aria-label="Models" className="max-h-80 overflow-y-auto py-1">
            {sections.map((s) => (
              <li key={s.title} role="presentation">
                <div className="px-3 pb-1 pt-2 text-[0.6875rem] font-medium uppercase tracking-wide text-muted">{s.title}</div>
                <ul role="presentation">
                  {s.items.map((e) => {
                    const idx = flat.indexOf(e);
                    return (
                      <li
                        key={`${s.title}-${e.ref}`}
                        id={idx === active ? `model-${idx}` : undefined}
                        role="option"
                        aria-selected={e.ref === value}
                        onMouseEnter={() => setActive(idx)}
                        onClick={() => choose(e.ref)}
                        className={`group flex cursor-pointer items-center gap-2 px-3 py-1.5 text-sm ${idx === active ? 'bg-surface-2' : ''}`}
                      >
                        <span className={`min-w-0 flex-1 truncate ${e.ref === value ? 'text-accent' : ''}`}>{e.name}</span>
                        <Badges e={e} />
                        <button
                          type="button"
                          onClick={(ev) => {
                            ev.stopPropagation();
                            toggleFav(e.ref);
                          }}
                          aria-label={favs.includes(e.ref) ? 'Remove from favorites' : 'Add to favorites'}
                          className={favs.includes(e.ref) ? 'text-accent' : 'text-muted opacity-0 group-hover:opacity-100'}
                        >
                          <Star size={12} fill={favs.includes(e.ref) ? 'currentColor' : 'none'} />
                        </button>
                      </li>
                    );
                  })}
                </ul>
              </li>
            ))}
            {flat.length === 0 && <li className="px-3 py-4 text-center text-sm text-muted">No models match.</li>}
          </ul>
        </div>
      )}
    </div>
  );
}
