import { useState } from 'react';
import type { BotSummary, ChatSettings, ConversationSummary } from '@zer0bot/core';
import { api } from './api';
import { Dialog, Field, inputClass } from './Dialog';

/** "" → null (use the bot's value), otherwise a number. */
const num = (v: string) => (v.trim() === '' ? null : Number(v));

/** Settings for one chat: extra instructions and overrides on top of the bot's defaults. */
export function ChatSettingsDialog({ chat, bot, onClose }: { chat: ConversationSummary; bot: BotSummary; onClose: () => void }) {
  const s = chat.settings;
  const [instructions, setInstructions] = useState(chat.instructions ?? '');
  const [temperature, setTemperature] = useState(s.temperature?.toString() ?? '');
  const [maxTokens, setMaxTokens] = useState(s.maxTokens?.toString() ?? '');
  const [context, setContext] = useState(s.contextMessages?.toString() ?? '');
  const [error, setError] = useState<string | null>(null);
  const fallback = (v: number | null, unit = '') => (v == null ? 'model default' : `${v}${unit}`);

  return (
    <Dialog title="Chat settings" onClose={onClose}>
      <form
        className="flex flex-col gap-4"
        onSubmit={(e) => {
          e.preventDefault();
          const settings: ChatSettings = { temperature: num(temperature), maxTokens: num(maxTokens), contextMessages: num(context) };
          void api
            .invoke('conversations:setSettings', { conversationId: chat.id, instructions, settings })
            .then(onClose)
            .catch((err: unknown) => setError(err instanceof Error ? err.message.replace(/^Error invoking remote method '[^']+': (Error: )?/, '') : String(err)));
        }}
      >
        <p className="text-xs text-muted">Only for this chat. Leave a field empty to use {bot.name}’s setting. The model, Think, Research and Memory you pick in the composer are remembered per chat too.</p>
        <Field label="Instructions for this chat" htmlFor="chat-instructions" hint={`Added after ${bot.name}’s own instructions${chat.project ? ' and the project’s' : ''}.`}>
          <textarea id="chat-instructions" rows={4} maxLength={20_000} value={instructions} onChange={(e) => setInstructions(e.target.value)} placeholder="e.g. Reply in Spanish. Keep answers under 100 words." className={`${inputClass} resize-y`} autoFocus />
        </Field>
        <div className="grid grid-cols-1 gap-3 sm:grid-cols-3">
          <Field label="Creativity (temperature)" htmlFor="chat-temp" hint={`Bot: ${fallback(bot.temperature)}. 0 = focused, 2 = wild.`}>
            <input id="chat-temp" type="number" min={0} max={2} step={0.1} value={temperature} onChange={(e) => setTemperature(e.target.value)} placeholder={bot.temperature?.toString() ?? 'default'} className={inputClass} />
          </Field>
          <Field label="Max reply length (tokens)" htmlFor="chat-max" hint={`Bot: ${fallback(bot.maxTokens)}.`}>
            <input id="chat-max" type="number" min={16} max={200000} step={1} value={maxTokens} onChange={(e) => setMaxTokens(e.target.value)} placeholder={bot.maxTokens?.toString() ?? 'default'} className={inputClass} />
          </Field>
          <Field label="Remember last N messages" htmlFor="chat-context" hint={`Bot: ${bot.contextMessages ?? 'all'}. Smaller is faster for local models.`}>
            <input id="chat-context" type="number" min={2} max={500} step={1} value={context} onChange={(e) => setContext(e.target.value)} placeholder={bot.contextMessages?.toString() ?? 'all'} className={inputClass} />
          </Field>
        </div>
        {error && <p role="alert" className="text-sm text-red-400">{error}</p>}
        <div className="flex items-center justify-end gap-2">
          <button
            type="button"
            onClick={() => {
              setInstructions('');
              setTemperature('');
              setMaxTokens('');
              setContext('');
            }}
            className="mr-auto rounded-full px-3 py-2 text-sm text-muted hover:text-fg"
          >
            Reset to bot defaults
          </button>
          <button type="button" onClick={onClose} className="rounded-full px-4 py-2 text-sm text-muted hover:text-fg">Cancel</button>
          <button type="submit" className="rounded-full bg-fg px-4 py-2 text-sm font-semibold text-bg">Save</button>
        </div>
      </form>
    </Dialog>
  );
}
