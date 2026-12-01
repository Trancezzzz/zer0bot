import { useEffect, useState } from 'react';
import { Play, Plus, Trash2 } from 'lucide-react';
import type { BotSummary, ScheduledTask } from '@zer0bot/core';
import { api } from './api';
import { cleanError } from './ChatPane';
import { Field, inputClass, Toggle } from './Dialog';

const DAYS = ['Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday'];
type Draft = Omit<ScheduledTask, 'lastRun' | 'createdAt' | 'id'> & { id?: string };

const describe = (t: Draft) =>
  t.every === 'hour' ? `Every hour at :${t.time.slice(3)}` : t.every === 'week' ? `Every ${DAYS[t.day ?? 1]} at ${t.time}` : `Every ${t.every === 'weekday' ? 'weekday' : 'day'} at ${t.time}`;

/** Settings → Tasks: prompts zer0bot runs on a schedule while it's open (or in the tray). */
export function TasksSettings() {
  const [bots, setBots] = useState<BotSummary[]>([]);
  useEffect(() => void api.invoke('bots:list').then(setBots), []);
  const [tasks, setTasks] = useState<ScheduledTask[] | null>(null);
  const [draft, setDraft] = useState<Draft | null>(null);
  const [status, setStatus] = useState<string | null>(null);
  const load = () => void api.invoke('tasks:list').then(setTasks);
  useEffect(load, []);

  const run = async (fn: () => Promise<unknown>, done?: string) => {
    setStatus(null);
    try {
      await fn();
      if (done) setStatus(done);
      load();
    } catch (err) {
      setStatus(cleanError(err));
    }
  };

  const blank = (): Draft => ({ name: '', prompt: '', botId: bots[0]?.id ?? '', every: 'day', time: '08:00', day: 1, enabled: true, research: false });
  const set = (p: Partial<Draft>) => setDraft((d) => (d ? { ...d, ...p } : d));

  if (!tasks) return null;
  return (
    <div className="flex max-w-xl flex-col gap-4">
      <p className="text-xs text-muted">
        zer0bot runs these prompts on its own while it’s open or in the tray. Each run starts a new chat with the bot you pick and sends you a notification. A run missed while
        the computer was asleep happens once when it wakes.
      </p>

      {tasks.length > 0 && (
        <ul className="flex flex-col gap-2">
          {tasks.map((t) => (
            <li key={t.id} className="flex items-center gap-3 rounded-xl border border-border p-3 text-sm">
              <button type="button" onClick={() => setDraft({ ...t })} className="min-w-0 flex-1 text-left">
                <span className="block truncate font-medium">{t.name}</span>
                <span className="block truncate text-xs text-muted">
                  {describe(t)} · {bots.find((b) => b.id === t.botId)?.name ?? 'Missing bot'}
                  {t.research && ' · Research'}
                  {!t.enabled && ' · Paused'}
                  {t.lastRun && ` · Last run ${new Date(t.lastRun).toLocaleString([], { dateStyle: 'short', timeStyle: 'short' })}`}
                </span>
              </button>
              <button type="button" onClick={() => void run(() => api.invoke('tasks:runNow', { id: t.id }), `Started “${t.name}”. It’s in the sidebar under its bot.`)} aria-label={`Run ${t.name} now`} title="Run now" className="flex min-h-[24px] min-w-[24px] items-center justify-center rounded-md text-muted hover:text-fg">
                <Play size={15} />
              </button>
              <button type="button" onClick={() => void run(() => api.invoke('tasks:delete', { id: t.id }))} aria-label={`Delete ${t.name}`} title="Delete" className="flex min-h-[24px] min-w-[24px] items-center justify-center rounded-md text-muted hover:text-red-400">
                <Trash2 size={15} />
              </button>
            </li>
          ))}
        </ul>
      )}

      {draft ? (
        <form
          className="flex flex-col gap-3 rounded-xl border border-border p-4"
          onSubmit={(e) => {
            e.preventDefault();
            void run(async () => {
              await api.invoke('tasks:save', draft);
              setDraft(null);
            });
          }}
        >
          <Field label="Name" htmlFor="task-name">
            <input id="task-name" required maxLength={80} value={draft.name} onChange={(e) => set({ name: e.target.value })} placeholder="e.g. Morning news brief" className={inputClass} autoFocus />
          </Field>
          <Field label="Prompt" htmlFor="task-prompt" hint="What to ask each time. The bot can use its tools: search, its Linux computer and so on.">
            <textarea id="task-prompt" required rows={4} value={draft.prompt} onChange={(e) => set({ prompt: e.target.value })} placeholder="Summarise today’s top AI news with sources." className={`${inputClass} resize-y`} />
          </Field>
          <Field label="Bot" htmlFor="task-bot">
            <select id="task-bot" value={draft.botId} onChange={(e) => set({ botId: e.target.value })} className={inputClass}>
              {bots.map((b) => <option key={b.id} value={b.id}>{b.name}</option>)}
            </select>
          </Field>
          <div className="flex flex-wrap gap-3">
            <Field label="Repeat" htmlFor="task-every">
              <select id="task-every" value={draft.every} onChange={(e) => set({ every: e.target.value as Draft['every'] })} className={inputClass}>
                <option value="hour">Every hour</option>
                <option value="day">Every day</option>
                <option value="weekday">Every weekday</option>
                <option value="week">Every week</option>
              </select>
            </Field>
            {draft.every === 'week' && (
              <Field label="Day" htmlFor="task-day">
                <select id="task-day" value={draft.day ?? 1} onChange={(e) => set({ day: Number(e.target.value) })} className={inputClass}>
                  {DAYS.map((d, i) => <option key={d} value={i}>{d}</option>)}
                </select>
              </Field>
            )}
            <Field label={draft.every === 'hour' ? 'Minute past the hour' : 'Time'} htmlFor="task-time">
              <input id="task-time" type="time" required value={draft.time} onChange={(e) => set({ time: e.target.value })} className={inputClass} />
            </Field>
          </div>
          <Toggle label="Deep research" hint="Read many sources and write a cited report (slower)." checked={draft.research} onChange={(research) => set({ research })} />
          <Toggle label="Enabled" hint="Pause a task without deleting it." checked={draft.enabled} onChange={(enabled) => set({ enabled })} />
          <div className="flex justify-end gap-2">
            <button type="button" onClick={() => setDraft(null)} className="rounded-full px-4 py-2 text-sm text-muted hover:text-fg">Cancel</button>
            <button type="submit" disabled={!draft.botId} className="rounded-full bg-fg px-4 py-2 text-sm font-semibold text-bg disabled:opacity-50">{draft.id ? 'Save' : 'Create task'}</button>
          </div>
        </form>
      ) : (
        <button type="button" disabled={!bots.length} onClick={() => setDraft(blank())} className="z-press flex items-center justify-center gap-2 self-start rounded-xl border border-border bg-surface-2 px-3 py-2 text-sm hover:border-accent disabled:opacity-50">
          <Plus size={14} aria-hidden="true" /> New task
        </button>
      )}
      {status && <p role="status" className="text-sm text-muted">{status}</p>}
    </div>
  );
}
