import { useEffect, useState } from 'react';
import { Brain, Check, Pencil, Table2, Trash2, TriangleAlert, X } from 'lucide-react';
import type { MemoryItem, UsageSummary } from '@zer0bot/core';
import { api, useEvent } from './api';
import { inputClass } from './Dialog';
import { Skeleton } from './Ring';

const usd = (n: number) => (n >= 100 ? `$${n.toFixed(0)}` : n >= 1 ? `$${n.toFixed(2)}` : n > 0 ? `$${n.toFixed(4)}` : '$0');
const tok = (n: number) => (n >= 1e6 ? `${(n / 1e6).toFixed(1)}M` : n >= 1e3 ? `${(n / 1e3).toFixed(1)}K` : String(n));
const monthName = (key: string, long = false) => {
  const [y, m] = key.split('-').map(Number);
  return new Date(y!, m! - 1, 1).toLocaleDateString([], { month: long ? 'long' : 'short', ...(long && { year: 'numeric' }) });
};

/** Settings → Memory: opt-in switch and the list of saved facts. */
export function MemorySettings() {
  const [enabled, setEnabled] = useState<boolean | null>(null);
  const [items, setItems] = useState<MemoryItem[] | null>(null);
  const [draft, setDraft] = useState('');
  const [editing, setEditing] = useState<{ id: string; text: string } | null>(null);
  const [confirmClear, setConfirmClear] = useState(false);
  const load = () => void api.invoke('memory:list').then(setItems);
  useEffect(() => {
    void api.invoke('settings:get', { key: 'memoryEnabled' }).then((v) => setEnabled(v === true));
    load();
  }, []);
  useEvent('memory:changed', load);

  return (
    <div className="flex flex-col gap-5">
      <label className="flex cursor-pointer items-start justify-between gap-4">
        <span>
          <span className="block text-sm font-semibold">Use memory</span>
          <span className="block text-xs text-muted">
            Off by default. When on, say “remember that…” and zer0bot offers to save it; saved facts are added to every chat (turn off per chat with the Memory toggle).
          </span>
        </span>
        <input
          type="checkbox"
          role="switch"
          checked={!!enabled}
          onChange={(e) => {
            setEnabled(e.target.checked);
            void api.invoke('settings:set', { key: 'memoryEnabled', value: e.target.checked });
          }}
          className="mt-1 h-5 w-5 shrink-0 accent-[var(--z-accent)]"
          aria-label="Use memory"
        />
      </label>

      <form
        className="flex gap-2"
        onSubmit={(e) => {
          e.preventDefault();
          if (draft.trim()) void api.invoke('memory:add', { content: draft }).then(() => setDraft(''));
        }}
      >
        <label htmlFor="memory-new" className="sr-only">
          Add a memory
        </label>
        <input id="memory-new" value={draft} onChange={(e) => setDraft(e.target.value)} maxLength={500} placeholder="I prefer concise answers with code examples" className={inputClass} />
        <button type="submit" disabled={!draft.trim()} className="z-press shrink-0 rounded-xl bg-fg px-3 text-sm font-semibold text-bg disabled:opacity-30">
          Add
        </button>
      </form>

      <ul className="flex flex-col gap-1.5" aria-label="Saved memories">
        {items === null && [0, 1].map((i) => <Skeleton key={i} className="h-9 rounded-xl" />)}
        {items?.length === 0 && (
          <li className="flex items-center gap-2 rounded-xl border border-dashed border-border px-3 py-4 text-sm text-muted">
            <Brain size={15} aria-hidden="true" /> Nothing saved yet.
          </li>
        )}
        {items?.map((m) => (
          <li key={m.id} className="group flex items-center gap-2 rounded-xl border border-border bg-surface-2/50 px-3 py-2 text-sm">
            {editing?.id === m.id ? (
              <form
                className="flex flex-1 gap-2"
                onSubmit={(e) => {
                  e.preventDefault();
                  void api.invoke('memory:update', { id: m.id, content: editing.text }).then(() => setEditing(null));
                }}
              >
                <input autoFocus aria-label="Edit memory" value={editing.text} onChange={(e) => setEditing({ id: m.id, text: e.target.value })} className="flex-1 bg-transparent outline-none" />
                <button type="submit" aria-label="Save memory" className="text-muted hover:text-fg">
                  <Check size={14} />
                </button>
                <button type="button" aria-label="Cancel" onClick={() => setEditing(null)} className="text-muted hover:text-fg">
                  <X size={14} />
                </button>
              </form>
            ) : (
              <>
                <span className="flex-1">{m.content}</span>
                <span className="flex gap-1 text-muted opacity-0 group-focus-within:opacity-100 group-hover:opacity-100">
                  <button type="button" aria-label={`Edit "${m.content}"`} onClick={() => setEditing({ id: m.id, text: m.content })} className="rounded p-0.5 hover:text-fg">
                    <Pencil size={13} />
                  </button>
                  <button type="button" aria-label={`Forget "${m.content}"`} onClick={() => void api.invoke('memory:delete', { id: m.id })} className="rounded p-0.5 hover:text-red-400">
                    <Trash2 size={13} />
                  </button>
                </span>
              </>
            )}
          </li>
        ))}
      </ul>
      {!!items?.length && (
        <button
          type="button"
          onBlur={() => setConfirmClear(false)}
          onClick={() => (confirmClear ? void api.invoke('memory:clear').then(() => setConfirmClear(false)) : setConfirmClear(true))}
          className={`w-fit rounded-full px-3 py-1.5 text-xs ${confirmClear ? 'bg-red-500/10 text-red-400' : 'text-muted hover:text-red-400'}`}
        >
          {confirmClear ? 'Click again to forget everything' : 'Forget everything'}
        </button>
      )}
    </div>
  );
}

/** One-series monthly spend chart: accent bars, hover tooltips, current month labelled, table view. */
function MonthlyChart({ months, current }: { months: UsageSummary['months']; current: string }) {
  const [hover, setHover] = useState<number | null>(null);
  const [table, setTable] = useState(false);
  // Free/local models cost nothing: chart tokens instead of an empty spend chart.
  const bySpend = months.some((m) => m.costUsd > 0);
  const value = (m: UsageSummary['months'][number]) => (bySpend ? m.costUsd : m.inputTokens + m.outputTokens);
  const fmt = (n: number) => (bySpend ? usd(n) : tok(n));
  const max = Math.max(...months.map(value), 0.0001);
  const now = months.find((m) => m.key === current);
  const summary = `Monthly ${bySpend ? 'spend' : 'tokens'}, last ${months.length} months. This month ${now ? fmt(value(now)) : fmt(0)}.`;
  return (
    <figure className="flex flex-col gap-2">
      <figcaption className="flex items-center justify-between text-xs text-muted">
        <span>{bySpend ? 'Spend' : 'Tokens'} by month</span>
        <button type="button" aria-pressed={table} onClick={() => setTable((t) => !t)} className="flex items-center gap-1 rounded-full px-2 py-0.5 hover:bg-surface-2 hover:text-fg">
          <Table2 size={12} aria-hidden="true" /> {table ? 'Chart' : 'Table'}
        </button>
      </figcaption>
      {table ? (
        <table className="w-full text-sm">
          <thead className="text-left text-xs text-muted">
            <tr>
              <th className="py-1 font-medium">Month</th>
              <th className="py-1 text-right font-medium">Spend</th>
              <th className="py-1 text-right font-medium">Tokens</th>
            </tr>
          </thead>
          <tbody className="tabular-nums">
            {months.map((m) => (
              <tr key={m.key} className="border-t border-border/60">
                <td className="py-1">{monthName(m.key, true)}</td>
                <td className="py-1 text-right">{usd(m.costUsd)}</td>
                <td className="py-1 text-right text-muted">{tok(m.inputTokens + m.outputTokens)}</td>
              </tr>
            ))}
          </tbody>
        </table>
      ) : (
        <div role="img" aria-label={summary} className="relative">
          <div className="flex h-32 items-end gap-[2px] border-b border-border">
            {months.map((m, i) => (
              <div
                key={m.key}
                className="group relative flex h-full flex-1 items-end"
                onMouseEnter={() => setHover(i)}
                onMouseLeave={() => setHover(null)}
              >
                {/* Thin bar, rounded data end, anchored to the baseline. */}
                <div
                  className={`mx-auto w-[60%] max-w-6 rounded-t-[4px] bg-accent transition-opacity duration-150 ${hover !== null && hover !== i ? 'opacity-45' : ''}`}
                  style={{ height: `${Math.max(value(m) > 0 ? 2 : 0, (value(m) / max) * 100)}%` }}
                />
                {m.key === current && value(m) > 0 && (
                  <span className="pointer-events-none absolute left-1/2 -translate-x-1/2 text-[0.6875rem] font-medium tabular-nums text-fg" style={{ bottom: `calc(${(value(m) / max) * 100}% + 4px)` }}>
                    {fmt(value(m))}
                  </span>
                )}
                {hover === i && (
                  <div className="z-fade-in pointer-events-none absolute bottom-full left-1/2 z-10 mb-1 -translate-x-1/2 whitespace-nowrap rounded-lg border border-border bg-surface px-2 py-1 text-xs shadow-lg">
                    <div className="font-medium">{monthName(m.key, true)}</div>
                    <div className="tabular-nums text-muted">
                      {usd(m.costUsd)} · {tok(m.inputTokens + m.outputTokens)} tokens
                    </div>
                  </div>
                )}
              </div>
            ))}
          </div>
          <div className="mt-1 flex gap-[2px] text-[0.625rem] text-muted">
            {months.map((m) => (
              <span key={m.key} className="flex-1 text-center">
                {monthName(m.key)}
              </span>
            ))}
          </div>
        </div>
      )}
    </figure>
  );
}

/** Ranked breakdown: a table with inline meters (text stays in text colours). */
function Ranked({ title, rows }: { title: string; rows: { label: string; cost: number; tokens: number; title?: string }[] }) {
  // Free/local usage: size the meters by tokens instead of an all-zero cost.
  const bySpend = rows.some((r) => r.cost > 0);
  const v = (r: { cost: number; tokens: number }) => (bySpend ? r.cost : r.tokens);
  const max = Math.max(...rows.map(v), 0.0001);
  if (!rows.length) return null;
  return (
    <section className="flex flex-col gap-1.5">
      <h4 className="text-xs font-medium uppercase tracking-wide text-muted">{title}</h4>
      <table className="w-full text-sm">
        <tbody className="tabular-nums">
          {rows.map((r) => (
            <tr key={r.label} className="group">
              <td className="w-[45%] max-w-0 truncate py-1 pr-2" title={r.title ?? r.label}>
                {r.label}
              </td>
              <td className="py-1" aria-hidden="true">
                <div className="h-1.5 overflow-hidden rounded-full bg-border/60">
                  <div className="h-full rounded-full bg-accent/80" style={{ width: `${Math.max(v(r) > 0 ? 2 : 0, (v(r) / max) * 100)}%` }} />
                </div>
              </td>
              <td className="w-20 py-1 pl-2 text-right">{usd(r.cost)}</td>
              <td className="w-16 py-1 text-right text-xs text-muted">{tok(r.tokens)}</td>
            </tr>
          ))}
        </tbody>
      </table>
    </section>
  );
}

/** Settings → Usage: spend this month, history, breakdowns and an optional budget. */
export function UsageSettings() {
  const [s, setS] = useState<UsageSummary | null>(null);
  const [budget, setBudget] = useState('');
  useEffect(() => {
    void api.invoke('usage:summary').then((x) => {
      setS(x);
      setBudget(x.budget ? String(x.budget) : '');
    });
  }, []);
  if (!s) {
    return (
      <div className="flex flex-col gap-3" role="status" aria-label="Loading usage">
        <Skeleton className="h-20 rounded-2xl" />
        <Skeleton className="h-36 rounded-2xl" />
      </div>
    );
  }
  const pct = s.budget ? s.month.costUsd / s.budget : 0;
  return (
    <div className="flex flex-col gap-6">
      <div className="grid gap-2 sm:grid-cols-3">
        {[
          [usd(s.month.costUsd), `spent in ${monthName(s.month.key, true)}`],
          [tok(s.month.inputTokens + s.month.outputTokens), 'tokens this month'],
          [String(s.month.messages), 'replies this month'],
        ].map(([v, l]) => (
          <div key={l} className="rounded-2xl border border-border bg-surface-2/40 p-3">
            <p className="text-2xl font-semibold tabular-nums tracking-tight">{v}</p>
            <p className="text-xs text-muted">{l}</p>
          </div>
        ))}
      </div>
      {s.budget !== null && pct >= 0.8 && (
        <p role="status" className="flex items-center gap-2 rounded-xl border border-amber-400/40 bg-amber-400/10 px-3 py-2 text-sm text-amber-300">
          <TriangleAlert size={15} aria-hidden="true" /> {pct >= 1 ? 'Over' : `${Math.round(pct * 100)}% of`} your {usd(s.budget)} monthly budget.
        </p>
      )}
      {s.months.length > 0 ? <MonthlyChart months={s.months} current={s.month.key} /> : <p className="text-sm text-muted">No usage yet. Costs appear here as you chat with paid models.</p>}
      <Ranked title="By provider (this month)" rows={s.byProvider.map((r) => ({ label: r.providerId, cost: r.costUsd, tokens: r.tokens }))} />
      <Ranked title="By model" rows={s.byModel.map((r) => ({ label: r.model.split('/').slice(1).join('/') || r.model, title: r.model, cost: r.costUsd, tokens: r.tokens }))} />
      <Ranked title="Top chats" rows={s.byChat.map((r) => ({ label: r.title, cost: r.costUsd, tokens: r.tokens }))} />
      <form
        className="flex items-end gap-2"
        onSubmit={(e) => {
          e.preventDefault();
          const n = Number(budget);
          void api.invoke('usage:setBudget', { budget: budget.trim() && n > 0 ? n : null });
        }}
      >
        <label className="flex flex-col gap-1.5 text-xs font-medium text-muted" htmlFor="budget">
          Monthly budget (USD, optional)
          <input id="budget" inputMode="decimal" value={budget} onChange={(e) => setBudget(e.target.value.replace(/[^\d.]/g, ''))} placeholder="e.g. 20" className={`${inputClass} w-40`} />
        </label>
        <button type="submit" className="rounded-xl border border-border px-3 py-2 text-sm hover:bg-surface-2">
          Save
        </button>
      </form>
      <p className="text-xs text-muted">Costs are estimates from published prices; local models are free. Your provider’s bill is the source of truth.</p>
    </div>
  );
}
