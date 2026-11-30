import { useEffect, useState } from 'react';
import { Check, Columns2, EyeOff, Trophy, X } from 'lucide-react';
import type { ModelGroup, StoredMessage } from '@zer0bot/core';
import { api, type LiveReply } from './api';
import { Markdown } from './Markdown';

export interface CompareRun {
  conversationId: string;
  userMessageId: string;
  prompt: string;
  blind: boolean;
  replies: { assistantMessageId: string; model: string }[];
}

const LETTERS = ['A', 'B', 'C', 'D'];

/** Picks 2–4 models for Compare, plus the blind option. */
export function CompareBar({
  models,
  selected,
  onChange,
  blind,
  onBlind,
  onClose,
}: {
  models: ModelGroup[];
  selected: string[];
  onChange: (refs: string[]) => void;
  blind: boolean;
  onBlind: (b: boolean) => void;
  onClose: () => void;
}) {
  const [board, setBoard] = useState<Record<string, { wins: number; rounds: number }> | null>(null);
  const all = models.flatMap((g) => g.models.map((m) => ({ ref: `${g.providerId}/${m.id}`, name: m.displayName, provider: g.providerName })));
  const name = (ref: string) => all.find((m) => m.ref === ref)?.name ?? ref;

  return (
    <div className="z-pop-in mb-2 flex flex-col gap-2 rounded-2xl border border-accent/30 bg-accent/5 px-3 py-2.5">
      <div className="flex items-center gap-2 text-xs">
        <Columns2 size={14} className="text-accent" aria-hidden="true" />
        <span className="font-semibold">Compare</span>
        <span className="text-muted">Pick 2–4 models. Your next message goes to all of them.</span>
        <span className="flex-1" />
        <label className="flex cursor-pointer items-center gap-1.5 text-muted hover:text-fg">
          <input type="checkbox" checked={blind} onChange={(e) => onBlind(e.target.checked)} className="h-3.5 w-3.5 accent-[var(--z-accent)]" />
          <EyeOff size={12} aria-hidden="true" /> Blind
        </label>
        <button type="button" onClick={() => void api.invoke('compare:leaderboard').then(setBoard)} className="flex items-center gap-1 text-muted hover:text-fg">
          <Trophy size={12} aria-hidden="true" /> Leaderboard
        </button>
        <button type="button" onClick={onClose} aria-label="Leave compare mode" className="rounded-full p-0.5 text-muted hover:text-fg">
          <X size={14} />
        </button>
      </div>
      <div className="flex flex-wrap gap-1.5" role="group" aria-label="Models to compare">
        {all.map((m) => {
          const on = selected.includes(m.ref);
          const full = !on && selected.length >= 4;
          return (
            <button
              key={m.ref}
              type="button"
              aria-pressed={on}
              disabled={full}
              onClick={() => onChange(on ? selected.filter((r) => r !== m.ref) : [...selected, m.ref])}
              title={m.provider}
              className={`rounded-full border px-2.5 py-1 text-xs transition-all duration-150 disabled:opacity-30 ${
                on ? 'border-accent bg-accent/15 text-accent' : 'border-border text-muted hover:border-muted hover:text-fg'
              }`}
            >
              {on && <Check size={11} className="mr-1 inline" aria-hidden="true" />}
              {m.name}
            </button>
          );
        })}
      </div>
      {board && (
        <div className="z-fade-in rounded-xl border border-border bg-surface p-2 text-xs">
          {Object.keys(board).length === 0 ? (
            <p className="text-muted">No blind picks yet. Turn on Blind, compare, and choose the best answer.</p>
          ) : (
            <ol className="flex flex-col gap-1">
              {Object.entries(board)
                .sort(([, a], [, b]) => b.wins / b.rounds - a.wins / a.rounds || b.wins - a.wins)
                .map(([ref, s], i) => (
                  <li key={ref} className="flex items-center gap-2">
                    <span className="w-4 text-muted">{i + 1}.</span>
                    <span className="flex-1 truncate">{name(ref)}</span>
                    <span className="tabular-nums text-muted">
                      {s.wins}/{s.rounds} wins · {Math.round((s.wins / s.rounds) * 100)}%
                    </span>
                  </li>
                ))}
            </ol>
          )}
        </div>
      )}
    </div>
  );
}

/** Side-by-side answers. Each column streams on its own; pick one to continue the chat with it. */
export function CompareView({
  run,
  liveById,
  modelName,
  onContinue,
  onClose,
}: {
  run: CompareRun;
  liveById: Record<string, LiveReply>;
  modelName: (ref: string) => string;
  onContinue: (assistantMessageId: string) => void;
  onClose: () => void;
}) {
  const [saved, setSaved] = useState<Record<string, StoredMessage>>({});
  const [revealed, setRevealed] = useState(!run.blind);
  const ids = run.replies.map((r) => r.assistantMessageId);
  const anyLive = ids.some((id) => liveById[id]);
  const idsKey = ids.join(',');

  // Reload saved replies (with usage) whenever a column finishes.
  const liveCount = ids.filter((id) => liveById[id]).length;
  useEffect(() => {
    void api.invoke('conversations:messagesById', { conversationId: run.conversationId, ids: idsKey.split(',') }).then((msgs) => setSaved(Object.fromEntries(msgs.map((m) => [m.id, m]))));
  }, [run.conversationId, idsKey, liveCount]);

  const choose = (winnerId: string) => {
    const winner = run.replies.find((r) => r.assistantMessageId === winnerId)!;
    if (run.blind && !revealed) {
      void api.invoke('compare:pick', { winner: winner.model, contenders: run.replies.filter((r) => r !== winner).map((r) => r.model) });
      setRevealed(true);
    }
    onContinue(winnerId);
  };

  return (
    <div className="z-fade-in flex h-full flex-col gap-3 px-4 pb-2 pt-16">
      <div className="flex items-center gap-2 px-2">
        <p className="min-w-0 flex-1 truncate text-sm">
          <span className="text-muted">Compared: </span>
          {run.prompt}
        </p>
        {!anyLive && (
          <button type="button" onClick={onClose} className="rounded-full px-3 py-1 text-xs text-muted hover:bg-surface-2 hover:text-fg">
            Back to chat
          </button>
        )}
      </div>
      <div className="grid min-h-0 flex-1 gap-3" style={{ gridTemplateColumns: `repeat(${run.replies.length}, minmax(0, 1fr))` }}>
        {run.replies.map((r, i) => {
          const live = liveById[r.assistantMessageId];
          const msg = saved[r.assistantMessageId];
          const text = live?.text ?? msg?.content.map((p) => (p.type === 'text' ? p.text : '')).join('') ?? '';
          const error = live?.extra.find((p) => p.type === 'error') ?? msg?.content.find((p) => p.type === 'error');
          const u = msg?.usage;
          const label = revealed ? modelName(r.model) : `Model ${LETTERS[i]}`;
          return (
            <section key={r.assistantMessageId} aria-label={label} className="z-fade-up flex min-h-0 flex-col overflow-hidden rounded-2xl border border-border bg-surface-2/50" style={{ animationDelay: `${i * 60}ms` }}>
              <header className="flex items-center gap-2 border-b border-border/70 px-3 py-2 text-xs">
                <span className={`h-2 w-2 rounded-full ${live ? 'z-pulse bg-accent' : error ? 'bg-red-400' : 'bg-muted'}`} aria-hidden="true" />
                <span className="flex-1 truncate font-semibold">{label}</span>
                {u && (
                  <span className="tabular-nums text-muted" title={`${u.inputTokens} in · ${u.outputTokens} out`}>
                    {u.latencyMs != null && `${(u.latencyMs / 1000).toFixed(1)}s · `}
                    {u.outputTokens} tok{u.costUsd != null && ` · $${u.costUsd.toFixed(4)}`}
                  </span>
                )}
              </header>
              <div className="z-scroll markdown min-h-0 flex-1 overflow-y-auto px-4 py-3 text-[0.875rem] leading-relaxed" aria-live="polite">
                {error && 'message' in error ? (
                  <p className="text-sm text-red-400">{error.message}</p>
                ) : text ? (
                  <div className={live ? 'z-streaming' : undefined}>
                    <Markdown text={text} streaming={!!live} />
                  </div>
                ) : (
                  <span className="flex items-center gap-1 py-1" role="status" aria-label="Waiting">
                    <span className="z-dot" />
                    <span className="z-dot" style={{ animationDelay: '150ms' }} />
                    <span className="z-dot" style={{ animationDelay: '300ms' }} />
                  </span>
                )}
              </div>
              <footer className="border-t border-border/70 p-2">
                <button
                  type="button"
                  disabled={!!live || !text}
                  onClick={() => choose(r.assistantMessageId)}
                  className="z-press w-full rounded-xl bg-fg py-1.5 text-xs font-semibold text-bg disabled:opacity-30"
                >
                  {run.blind && !revealed ? 'This one is best' : 'Continue with this answer'}
                </button>
              </footer>
            </section>
          );
        })}
      </div>
    </div>
  );
}
