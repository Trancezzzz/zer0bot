import { useState } from 'react';
import { BOT_COLORS, type BotSummary, type ModelGroup } from '@zer0bot/core';
import { api } from './api';
import { BotAvatar } from './BotAvatar';
import { Dialog, Field, inputClass } from './Dialog';

/** Create (bot = null) or edit a bot. */
export function BotEditor({
  bot,
  models,
  canDelete,
  onClose,
  onSaved,
}: {
  bot: BotSummary | null;
  models: ModelGroup[];
  canDelete: boolean;
  onClose: () => void;
  onSaved: (id: string | null) => void;
}) {
  const [name, setName] = useState(bot?.name ?? '');
  const [avatar, setAvatar] = useState(bot?.avatar ?? '');
  const [color, setColor] = useState(() => bot?.color ?? BOT_COLORS[Math.floor(Math.random() * BOT_COLORS.length)]!);
  const [systemPrompt, setSystemPrompt] = useState(bot?.systemPrompt ?? '');
  const [defaultModel, setDefaultModel] = useState(bot?.defaultModel ?? '');
  const [pinned, setPinned] = useState(bot?.pinned ?? false);
  const [confirmDelete, setConfirmDelete] = useState(false);
  const [error, setError] = useState<string | null>(null);

  async function save(e: React.FormEvent) {
    e.preventDefault();
    const input = { name: name.trim(), avatar: avatar.trim() || null, color, systemPrompt, defaultModel: defaultModel || null, pinned };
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
    <Dialog title={bot ? `Edit ${bot.name}` : 'New bot'} onClose={onClose}>
      <form onSubmit={(e) => void save(e)} className="flex flex-col gap-4">
        <div className="flex items-center gap-4">
          <BotAvatar bot={{ name, avatar: avatar || null, color }} size={56} />
          <div className="flex flex-1 flex-col gap-3">
            <Field label="Name" htmlFor="bot-name">
              <input id="bot-name" required maxLength={48} value={name} onChange={(e) => setName(e.target.value)} placeholder="e.g. Inbox Manager" className={inputClass} autoFocus />
            </Field>
          </div>
        </div>

        <div className="flex gap-4">
          <Field label="Avatar glyph" htmlFor="bot-avatar" hint="Optional: 1–2 characters.">
            <input id="bot-avatar" maxLength={2} value={avatar} onChange={(e) => setAvatar(e.target.value)} placeholder="⌘" className={`${inputClass} w-20 text-center`} />
          </Field>
          <fieldset className="flex flex-col gap-1.5">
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
        </div>

        <Field label="Instructions (system prompt)" htmlFor="bot-prompt" hint="What this bot is for and how it should answer.">
          <textarea id="bot-prompt" rows={6} value={systemPrompt} onChange={(e) => setSystemPrompt(e.target.value)} className={`${inputClass} resize-y`} placeholder="You are Inbox Manager. Triage my email…" />
        </Field>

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

        <label className="flex items-center gap-2 text-sm">
          <input type="checkbox" checked={pinned} onChange={(e) => setPinned(e.target.checked)} className="h-4 w-4 accent-[var(--z-accent)]" />
          Pin to the top of the sidebar
        </label>

        {error && <p role="alert" className="text-sm text-red-400">{error}</p>}

        <div className="flex items-center gap-2 pt-2">
          {bot && canDelete && (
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
