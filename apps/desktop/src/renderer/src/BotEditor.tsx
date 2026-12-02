import { useState } from 'react';
import { BOT_COLORS, DEFAULT_SYSTEM_PROMPT, type BotSummary, type ModelGroup } from '@zer0bot/core';
import { Circle, Download, Plus, Upload, X } from 'lucide-react';
import { api } from './api';
import { BOT_ICONS } from './botIcons';
import { BotAvatar } from './BotAvatar';
import { KnowledgePanel } from './Knowledge';
import { ToolAllowlist } from './ToolAllowlist';
import { SandboxPanel } from './Sandbox';
import { Dialog, Field, inputClass, Toggle } from './Dialog';

/** Create (bot = null) or edit a bot. */
export function BotEditor({
  bot,
  models,
  onClose,
  onSaved,
}: {
  bot: BotSummary | null;
  models: ModelGroup[];
  onClose: () => void;
  onSaved: (id: string | null) => void;
}) {
  const [name, setName] = useState(bot?.name ?? '');
  const [avatar, setAvatar] = useState(bot?.avatar ?? '');
  const [color, setColor] = useState(() => bot?.color ?? BOT_COLORS[Math.floor(Math.random() * BOT_COLORS.length)]!);
  const [systemPrompt, setSystemPrompt] = useState(bot?.systemPrompt ?? DEFAULT_SYSTEM_PROMPT);
  const [starters, setStarters] = useState<string[]>(bot?.starters ?? []);
  const [temperature, setTemperature] = useState<number | null>(bot?.temperature ?? null);
  const [maxTokens, setMaxTokens] = useState<number | null>(bot?.maxTokens ?? null);
  const [contextMessages, setContextMessages] = useState<number | null>(bot?.contextMessages ?? null);
  const [think, setThink] = useState(bot?.think ?? false);
  // New bots get their own tiny box by default; it's only created the first time it's used.
  const [sandbox, setSandbox] = useState(bot?.sandbox ?? { enabled: true, fullAccess: true });
  const [defaultModel, setDefaultModel] = useState(bot?.defaultModel ?? '');
  const [pinned, setPinned] = useState(bot?.pinned ?? false);
  const [enabledTools, setEnabledTools] = useState<string[] | null>(bot?.enabledTools ?? null);
  const [confirmDelete, setConfirmDelete] = useState(false);
  const [error, setError] = useState<string | null>(null);

  async function save(e: React.FormEvent) {
    e.preventDefault();
    const input = {
      name: name.trim(),
      avatar: avatar.trim() || null,
      color,
      systemPrompt,
      defaultModel: defaultModel || null,
      pinned,
      enabledTools,
      starters: starters.map((s) => s.trim()).filter(Boolean),
      temperature,
      maxTokens,
      contextMessages,
      think,
      sandbox,
    };
    try {
      if (bot) {
        await api.invoke('bots:update', { id: bot.id, ...input });
        onSaved(bot.id);
      } else {
        const { id } = await api.invoke('bots:create', input);
        onSaved(id);
      }
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err));
    }
  }

  async function remove() {
    if (!bot) return;
    if (!confirmDelete) return setConfirmDelete(true);
    await api.invoke('bots:delete', { id: bot.id });
    onSaved(null);
  }

  return (
    <Dialog title={bot ? `Edit ${bot.name}` : 'New bot'} onClose={onClose} wide>
      <form onSubmit={(e) => void save(e)} className="flex flex-col gap-4">
        <div className="flex items-center gap-4">
          <BotAvatar bot={{ name, avatar: avatar || null, color }} size={56} />
          <div className="flex flex-1 flex-col gap-3">
            <Field label="Name" htmlFor="bot-name">
              <input id="bot-name" required maxLength={48} value={name} onChange={(e) => setName(e.target.value)} placeholder="e.g. Inbox Manager" className={inputClass} autoFocus />
            </Field>
          </div>
        </div>

        <fieldset>
          <legend className="mb-1.5 text-xs font-medium text-muted">Icon</legend>
          <div className="flex flex-wrap gap-1.5" role="radiogroup" aria-label="Icon">
            {[null, ...Object.keys(BOT_ICONS)].map((name) => {
              const Icon = name ? BOT_ICONS[name]! : null;
              const selected = (avatar || null) === name;
              return (
                <button
                  key={name ?? 'ring'}
                  type="button"
                  role="radio"
                  aria-checked={selected}
                  aria-label={name ?? 'zer0 ring'}
                  title={name ?? 'zer0 ring'}
                  onClick={() => setAvatar(name ?? '')}
                  className={`flex h-8 w-8 items-center justify-center rounded-lg transition-colors duration-150 ${
                    selected ? 'bg-fg text-bg' : 'text-muted hover:bg-surface-2 hover:text-fg'
                  }`}
                >
                  {Icon ? <Icon size={16} /> : <Circle size={14} strokeWidth={3} />}
                </button>
              );
            })}
          </div>
        </fieldset>

        <fieldset>
          <legend className="mb-1.5 text-xs font-medium text-muted">Colour</legend>
          <div className="flex flex-wrap gap-2">
            {BOT_COLORS.map((c) => (
              <button
                key={c}
                type="button"
                onClick={() => setColor(c)}
                aria-label={`Colour ${c}`}
                aria-pressed={c === color}
                className={`h-7 w-7 rounded-full transition-transform duration-150 ${c === color ? 'scale-110 ring-2 ring-fg ring-offset-2 ring-offset-surface' : ''}`}
                style={{ background: c }}
              />
            ))}
          </div>
        </fieldset>

        <Field label="Instructions (system prompt)" htmlFor="bot-prompt" hint="What this bot is for and how it should answer.">
          <textarea id="bot-prompt" rows={6} value={systemPrompt} onChange={(e) => setSystemPrompt(e.target.value)} className={`${inputClass} resize-y`} placeholder="You are Inbox Manager. Triage my email…" />
        </Field>

        <fieldset className="flex flex-col gap-1.5">
          <legend className="mb-1.5 text-xs font-medium text-muted">Conversation starters</legend>
          <p className="-mt-1 text-xs text-muted">Shown as one-click prompts on a new chat with this bot.</p>
          {starters.map((s, i) => (
            <div key={i} className="flex gap-1.5">
              <input
                aria-label={`Starter ${i + 1}`}
                value={s}
                maxLength={200}
                onChange={(e) => setStarters((list) => list.map((x, j) => (j === i ? e.target.value : x)))}
                placeholder="e.g. Summarise my unread email"
                className={inputClass}
              />
              <button type="button" aria-label={`Remove starter ${i + 1}`} onClick={() => setStarters((list) => list.filter((_, j) => j !== i))} className="flex h-9 w-9 shrink-0 items-center justify-center rounded-xl text-muted hover:bg-surface-2 hover:text-fg">
                <X size={14} />
              </button>
            </div>
          ))}
          {starters.length < 4 && (
            <button type="button" onClick={() => setStarters((list) => [...list, ''])} className="flex w-fit items-center gap-1.5 rounded-full px-2 py-1 text-xs text-muted hover:bg-surface-2 hover:text-fg">
              <Plus size={13} aria-hidden="true" /> Add a starter
            </button>
          )}
        </fieldset>

        <Field label="Default model" htmlFor="bot-model">
          <select id="bot-model" value={defaultModel} onChange={(e) => setDefaultModel(e.target.value)} className={inputClass}>
            <option value="">App default</option>
            {models.map((g) => (
              <optgroup key={g.providerId} label={g.providerName}>
                {g.models.map((m) => (
                  <option key={m.id} value={`${g.providerId}/${m.id}`}>{m.displayName}</option>
                ))}
              </optgroup>
            ))}
            {defaultModel && !models.some((g) => g.models.some((m) => `${g.providerId}/${m.id}` === defaultModel)) && (
              <option value={defaultModel}>{defaultModel} (not connected)</option>
            )}
          </select>
        </Field>

        <fieldset className="flex flex-col gap-3 rounded-xl border border-border p-3">
          <legend className="px-1 text-xs font-medium text-muted">Responses</legend>
          <div className="flex flex-col gap-1.5">
            <div className="flex items-center justify-between gap-3">
              <label htmlFor="bot-temp" className="text-sm">Creativity (temperature)</label>
              <label className="flex items-center gap-1.5 text-xs text-muted">
                <input type="checkbox" checked={temperature === null} onChange={(e) => setTemperature(e.target.checked ? null : 0.7)} className="h-3.5 w-3.5 accent-[var(--z-accent)]" />
                Model default
              </label>
            </div>
            {temperature !== null && (
              <div className="flex items-center gap-3">
                <span className="text-xs text-muted">Precise</span>
                <input id="bot-temp" type="range" min={0} max={2} step={0.1} value={temperature} onChange={(e) => setTemperature(Number(e.target.value))} className="flex-1 accent-[var(--z-accent)]" aria-valuetext={temperature.toFixed(1)} />
                <span className="text-xs text-muted">Creative</span>
                <span className="w-8 text-right font-mono text-xs tabular-nums">{temperature.toFixed(1)}</span>
              </div>
            )}
          </div>
          <div className="flex items-center justify-between gap-3">
            <label htmlFor="bot-max" className="whitespace-nowrap text-sm">Max reply length</label>
            <select id="bot-max" value={maxTokens ?? ''} onChange={(e) => setMaxTokens(e.target.value ? Number(e.target.value) : null)} className={`${inputClass} max-w-44`}>
              <option value="">Model default</option>
              {[...new Set([256, 512, 1024, 2048, 4096, 8192, 16384, 32768, ...(maxTokens ? [maxTokens] : [])])].sort((a, b) => a - b).map((n) => (
                <option key={n} value={n}>{n.toLocaleString()} tokens</option>
              ))}
            </select>
          </div>
          <div className="flex items-center justify-between gap-3">
            <label htmlFor="bot-context" className="whitespace-nowrap text-sm">Remember</label>
            <select id="bot-context" value={contextMessages ?? ''} onChange={(e) => setContextMessages(e.target.value ? Number(e.target.value) : null)} className={`${inputClass} max-w-44`}>
              <option value="">The whole chat</option>
              {[...new Set([6, 10, 20, 40, 80, ...(contextMessages ? [contextMessages] : [])])].sort((a, b) => a - b).map((n) => (
                <option key={n} value={n}>Last {n} messages</option>
              ))}
            </select>
          </div>
          <Toggle label="Think by default" hint="New chats start with Think on (for reasoning models)." checked={think} onChange={setThink} />
        </fieldset>

        <ToolAllowlist value={enabledTools} onChange={setEnabledTools} />

        <SandboxPanel botId={bot?.id ?? null} value={sandbox} onChange={setSandbox} />

        {bot ? (
          <KnowledgePanel botId={bot.id} />
        ) : (
          <p className="text-xs text-muted">Create the bot to attach files and folders it can draw on.</p>
        )}

        <label className="flex items-center gap-2 text-sm">
          <input type="checkbox" checked={pinned} onChange={(e) => setPinned(e.target.checked)} className="h-4 w-4 accent-[var(--z-accent)]" />
          Pin to the top of the sidebar
        </label>

        {error && <p role="alert" className="text-sm text-red-400">{error}</p>}

        <div className="flex items-center gap-2 pt-2">
          {bot ? (
            <button type="button" onClick={() => void api.invoke('bots:export', { id: bot.id })} className="flex items-center gap-1.5 rounded-full px-3 py-2 text-sm text-muted hover:bg-surface-2 hover:text-fg">
              <Download size={14} aria-hidden="true" /> Export
            </button>
          ) : (
            <button
              type="button"
              onClick={() =>
                void api.invoke('bots:import').then(
                  (r) => r && onSaved(r.id),
                  (err: unknown) => setError(err instanceof Error ? err.message.replace(/^Error invoking remote method '[^']+': (Error: )?/, '') : String(err)),
                )
              }
              className="flex items-center gap-1.5 rounded-full px-3 py-2 text-sm text-muted hover:bg-surface-2 hover:text-fg"
            >
              <Upload size={14} aria-hidden="true" /> Import a bot file…
            </button>
          )}
          {bot && (
            <button type="button" onClick={() => void remove()} className="rounded-full px-3 py-2 text-sm text-red-400 hover:bg-red-500/10">
              {confirmDelete ? 'Click again to delete bot and its chats' : 'Delete bot'}
            </button>
          )}
          <span className="flex-1" />
          <button type="submit" className="rounded-full bg-fg px-4 py-2 text-sm font-semibold text-bg">
            {bot ? 'Save' : 'Create bot'}
          </button>
        </div>
      </form>
    </Dialog>
  );
}
