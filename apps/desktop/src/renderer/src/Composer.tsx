import { useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';
import {
  ArrowUp, AtSign, AudioLines, BookOpen, Bot, Brain, Columns2, Cpu, FileDown, ImagePlus, NotebookPen, Paperclip, SquarePen, Square, Telescope, TriangleAlert, type LucideIcon,
} from 'lucide-react';
import type { BotSummary, SavedPrompt } from '@zer0bot/core';
import { AttachmentTray, filesFrom, type Attachments, type VisionCheck } from './Attachments';
import { BotAvatar } from './BotAvatar';
import { fuzzyScore } from './ModelPicker';
import { MicButton, type TalkPhase } from './Voice';
import { t } from './i18n';

export interface ComposerActions {
  openModelPicker: () => void;
  toggleCompare: () => void;
  newChat: () => void;
  exportChat: () => void;
  usePrompt: (p: SavedPrompt) => void;
  switchBot: (id: string) => void;
  toggleThink: () => void;
  toggleResearch: () => void;
}

interface Suggestion {
  key: string;
  label: string;
  hint?: string;
  Icon?: LucideIcon;
  bot?: BotSummary;
  apply: () => void;
}

const COMMANDS: { name: string; hint: string; Icon: LucideIcon; needsThink?: boolean }[] = [
  { name: 'model', hint: 'Choose a model', Icon: Cpu },
  { name: 'compare', hint: 'Compare models side by side', Icon: Columns2 },
  { name: 'prompt', hint: 'Insert a saved prompt', Icon: BookOpen },
  { name: 'bot', hint: 'Switch to another bot', Icon: Bot },
  { name: 'new', hint: 'Start a new chat', Icon: SquarePen },
  { name: 'image', hint: 'Generate an image', Icon: ImagePlus },
  { name: 'export', hint: 'Save this chat (.zer0bot, Markdown or JSON)', Icon: FileDown },
  { name: 'think', hint: 'Toggle Think for reasoning models', Icon: Brain, needsThink: true },
  { name: 'research', hint: 'Deep research: many sources, then a cited report', Icon: Telescope },
];

/** Finds a leading "@Bot Name" (longest name wins, so "@Inbox Manager" beats "@Inbox"). */
export function parseMention(text: string, bots: BotSummary[]): { bot: BotSummary; rest: string } | null {
  if (!text.startsWith('@')) return null;
  const lower = text.toLowerCase();
  const bot = [...bots].sort((a, b) => b.name.length - a.name.length).find((b) => lower.startsWith(`@${b.name.toLowerCase()}`) && /^(\s|$)/.test(text.slice(b.name.length + 1)));
  return bot ? { bot, rest: text.slice(bot.name.length + 1).trim() } : null;
}

export function Composer(props: {
  placeholder: string;
  busy: boolean;
  attachments: Attachments;
  prefill: { text: string; n: number } | null;
  bots: BotSummary[];
  prompts: SavedPrompt[];
  actions: ComposerActions;
  onSend: (text: string, opts: { asBot?: string }) => void;
  onStop: () => void;
  picker: React.ReactNode;
  canThink: boolean;
  think: boolean;
  research: boolean;
  vision?: VisionCheck;
  talk: { phase: TalkPhase; toggle: () => void };
  /** null = memory is off in Settings (no toggle shown). */
  memoryOn: boolean | null;
  onToggleMemory: () => void;
  onEditLast: () => void;
  onError: (msg: string) => void;
  used: number;
  contextWindow?: number;
  compareCount?: number;
  /** Keeps unsent text per chat (null = no draft, e.g. private chats; undefined = the chat is still loading). */
  draftKey?: string | null;
}) {
  const [text, setText] = useState('');
  // Drafts: restore when switching chats; save as you type. loadedKey stops one chat's text
  // being written under the next chat's key during the switch. While a chat loads (undefined) the box
  // starts empty, and what you type then is kept unless the chat has a saved draft.
  const [loadedKey, setLoadedKey] = useState<string | null | undefined>(null);
  if (props.draftKey !== loadedKey) {
    const stored = props.draftKey ? localStorage.getItem(`zer0bot.draft.${props.draftKey}`) : null;
    setText(props.draftKey === undefined ? '' : (stored ?? (loadedKey === undefined ? text : '')));
    setLoadedKey(props.draftKey);
  }
  useEffect(() => {
    if (!props.draftKey || loadedKey !== props.draftKey) return;
    const k = `zer0bot.draft.${props.draftKey}`;
    if (text) localStorage.setItem(k, text);
    else localStorage.removeItem(k);
  }, [text, loadedKey, props.draftKey]);
  const [seenPrefill, setSeenPrefill] = useState(props.prefill?.n ?? 0);
  const [active, setActive] = useState(0);
  const [dismissed, setDismissed] = useState<string | null>(null);
  const ta = useRef<HTMLTextAreaElement>(null);
  const fileInput = useRef<HTMLInputElement>(null);
  const { busy, onStop, attachments: a, actions } = props;

  // Deep links, "Open in full window" and prompts prefill the composer (never auto-send).
  if (props.prefill && props.prefill.n !== seenPrefill) {
    setSeenPrefill(props.prefill.n);
    setText(props.prefill.text);
  }

  useLayoutEffect(() => {
    const el = ta.current;
    if (!el) return;
    el.style.height = 'auto';
    el.style.height = `${Math.min(el.scrollHeight, 240)}px`;
  }, [text]);

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => e.key === 'Escape' && busy && onStop();
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [busy, onStop]);

  const clearAnd = (fn: () => void) => () => {
    setText('');
    fn();
  };

  // Suggestions for "/command", "/prompt …", "/bot …" and "@bot".
  const suggestions = useMemo((): Suggestion[] => {
    if (dismissed === text) return [];
    const rank = <T,>(items: T[], q: string, key: (t: T) => string) =>
      items
        .map((t) => ({ t, s: fuzzyScore(q, key(t)) }))
        .filter((x): x is { t: T; s: number } => x.s !== null)
        .sort((x, y) => y.s - x.s)
        .map((x) => x.t)
        .slice(0, 8);
    const sub = /^\/(prompt|bot)\s+(.*)$/i.exec(text);
    if (sub) {
      const q = sub[2] ?? '';
      if (sub[1]!.toLowerCase() === 'prompt') {
        return rank(props.prompts, q, (p) => `${p.name} ${p.tags.join(' ')}`).map((p) => ({
          key: p.id, label: p.name, hint: p.body.replace(/\s+/g, ' ').slice(0, 70), Icon: BookOpen, apply: clearAnd(() => actions.usePrompt(p)),
        }));
      }
      return rank(props.bots, q, (b) => b.name).map((b) => ({ key: b.id, label: b.name, bot: b, apply: clearAnd(() => actions.switchBot(b.id)) }));
    }
    const cmd = /^\/(\w*)$/.exec(text);
    if (cmd) {
      return rank(COMMANDS.filter((c) => !c.needsThink || props.canThink), cmd[1] ?? '', (c) => c.name).map((c) => ({
        key: c.name,
        label: `/${c.name}`,
        hint: c.hint,
        Icon: c.Icon,
        apply: () => {
          if (c.name === 'prompt' || c.name === 'bot' || c.name === 'image') return setText(`/${c.name} `);
          setText('');
          if (c.name === 'model') actions.openModelPicker();
          else if (c.name === 'compare') actions.toggleCompare();
          else if (c.name === 'new') actions.newChat();
          else if (c.name === 'export') actions.exportChat();
          else if (c.name === 'think') actions.toggleThink();
          else if (c.name === 'research') actions.toggleResearch();
        },
      }));
    }
    const at = /^@([^\s]*)$/.exec(text);
    if (at) {
      return rank(props.bots, at[1] ?? '', (b) => b.name).map((b) => ({
        key: b.id, label: b.name, hint: 'Ask this bot just this once', bot: b, apply: () => setText(`@${b.name} `),
      }));
    }
    return [];
    // eslint-disable-next-line react-hooks/exhaustive-deps -- actions are stable callbacks from the parent
  }, [text, dismissed, props.prompts, props.bots, props.canThink]);

  const mention = parseMention(text, props.bots);
  const canSend = (text.trim() || a.items.length) && !a.busy && !busy && !(mention && !mention.rest && !a.items.length);
  const submit = () => {
    if (!canSend) return;
    if (mention) props.onSend(mention.rest, { asBot: mention.bot.id });
    else props.onSend(text, {});
    setText('');
  };

  const total = props.used + Math.ceil(text.length / 4);
  const ratio = props.contextWindow ? total / props.contextWindow : 0;
  const open = suggestions.length > 0;
  const sel = Math.min(active, suggestions.length - 1);

  return (
    <div className="@container relative">
      {open && (
        <ul
          id="composer-suggestions"
          role="listbox"
          aria-label="Suggestions"
          className="z-popover absolute bottom-full left-0 z-20 mb-2 w-full max-w-md overflow-hidden rounded-2xl border border-border bg-surface/95 py-1 shadow-2xl backdrop-blur-xl"
          style={{ '--z-origin': 'bottom left' } as React.CSSProperties}
        >
          {suggestions.map((s, i) => (
            <li
              key={s.key}
              id={`sugg-${i}`}
              role="option"
              aria-selected={i === sel}
              onMouseEnter={() => setActive(i)}
              onMouseDown={(e) => {
                e.preventDefault();
                s.apply();
                setActive(0);
              }}
              className={`flex cursor-pointer items-center gap-2.5 px-3 py-2 text-sm ${i === sel ? 'bg-surface-2' : ''}`}
            >
              {s.bot ? <BotAvatar bot={s.bot} size={20} /> : s.Icon && <s.Icon size={15} className="text-muted" aria-hidden="true" />}
              <span className="font-medium">{s.label}</span>
              {s.hint && <span className="min-w-0 flex-1 truncate text-xs text-muted">{s.hint}</span>}
            </li>
          ))}
        </ul>
      )}
      <div className="z-composer rounded-[26px] border border-border bg-surface-2/90 p-2 backdrop-blur-xl transition-all duration-200 focus-within:border-accent/40">
        <AttachmentTray a={a} vision={props.vision} />
        {mention && (
          <div className="z-pop-in flex items-center gap-1.5 px-3 pt-1 text-xs text-accent">
            <AtSign size={12} aria-hidden="true" /> This message goes to <strong>{mention.bot.name}</strong>
          </div>
        )}
        <label htmlFor="composer" className="sr-only">
          {props.placeholder}
        </label>
        <textarea
          id="composer"
          ref={ta}
          rows={1}
          value={text}
          autoFocus
          role="combobox"
          aria-expanded={open}
          aria-controls={open ? 'composer-suggestions' : undefined}
          aria-activedescendant={open ? `sugg-${sel}` : undefined}
          aria-autocomplete="list"
          onChange={(e) => {
            setText(e.target.value);
            setActive(0);
          }}
          onPaste={(e) => {
            const files = filesFrom(e.clipboardData);
            if (files.length) {
              e.preventDefault();
              void a.add(files);
            }
          }}
          onKeyDown={(e) => {
            if (open) {
              if (e.key === 'ArrowDown' || e.key === 'ArrowUp') {
                e.preventDefault();
                setActive((i) => (i + (e.key === 'ArrowDown' ? 1 : suggestions.length - 1)) % suggestions.length);
                return;
              }
              if (e.key === 'Enter' || e.key === 'Tab') {
                e.preventDefault();
                suggestions[sel]?.apply();
                setActive(0);
                return;
              }
              if (e.key === 'Escape') {
                e.preventDefault();
                e.stopPropagation();
                setDismissed(text);
                return;
              }
            }
            // Send key is a setting: Enter (Shift+Enter = new line) or Ctrl/⌘+Enter (Enter = new line).
            const modSend = document.documentElement.dataset['sendKey'] === 'mod-enter';
            if (e.key === 'Enter' && !e.nativeEvent.isComposing && (modSend ? e.ctrlKey || e.metaKey : !e.shiftKey)) {
              e.preventDefault();
              submit();
            } else if (e.key === 'ArrowUp' && !text) {
              e.preventDefault();
              props.onEditLast();
            }
          }}
          placeholder={props.compareCount ? `Ask ${props.compareCount} models at once…` : props.placeholder}
          className="block max-h-60 w-full resize-none bg-transparent px-3 py-2 text-[0.9375rem] outline-none placeholder:text-muted"
        />
        <div className="flex items-center gap-1 px-1">
          <input
            ref={fileInput}
            type="file"
            multiple
            hidden
            aria-hidden="true"
            tabIndex={-1}
            onChange={(e) => {
              void a.add(Array.from(e.target.files ?? []));
              e.target.value = '';
            }}
          />
          <button
            type="button"
            onClick={() => fileInput.current?.click()}
            aria-label={t('composer.attach')}
            title={t('composer.attachHint')}
            className="flex h-8 w-8 items-center justify-center rounded-full text-muted transition-colors duration-150 hover:bg-border hover:text-fg"
          >
            <Paperclip size={15} />
          </button>
          <MicButton onText={(t) => setText((x) => (x.trim() ? `${x.trimEnd()} ${t}` : t))} onError={props.onError} />
          <button
            type="button"
            onClick={props.talk.toggle}
            aria-pressed={props.talk.phase !== 'off'}
            title="Talk hands-free: speak, hear the reply, keep talking"
            className={`flex h-8 items-center gap-1.5 rounded-full px-2 text-xs transition-colors duration-150 ${props.talk.phase !== 'off' ? 'bg-accent/15 text-accent' : 'text-muted hover:bg-border hover:text-fg'}`}
          >
            <AudioLines size={15} className={props.talk.phase === 'hearing' || props.talk.phase === 'speaking' ? 'animate-pulse' : ''} aria-hidden="true" />
            <span role="status">{{ off: 'Talk', listening: 'Listening…', hearing: 'Hearing you…', thinking: 'Thinking…', speaking: 'Speaking…' }[props.talk.phase]}</span>
          </button>
          {!props.compareCount && props.picker}
          {props.canThink && (
            <button
              type="button"
              onClick={actions.toggleThink}
              aria-pressed={props.think}
              className={`flex items-center gap-1.5 rounded-full px-3 py-1.5 text-xs transition-all duration-200 ${
                props.think ? 'bg-accent/15 text-accent shadow-[0_0_0_1px_color-mix(in_oklab,var(--z-accent)_35%,transparent)]' : 'text-muted hover:bg-border hover:text-fg'
              }`}
            >
              <Brain size={13} aria-hidden="true" /> Think
            </button>
          )}
          {!props.compareCount && <Toggle on={props.research} onClick={actions.toggleResearch} Icon={Telescope} label="Research" title="Deep research: searches many sources, reads them and writes a cited report" />}
          {props.memoryOn !== null && <Toggle on={props.memoryOn} onClick={props.onToggleMemory} Icon={NotebookPen} label="Memory" title="Use your saved memories in this chat" />}
          <span className="hidden whitespace-nowrap text-[0.6875rem] text-muted @3xl:inline">{t('composer.hint')}</span>
          <span className="flex-1" />
          {props.contextWindow && !props.compareCount && (
            <span
              className={`mr-2 flex items-center gap-1.5 text-[0.6875rem] ${ratio >= 0.8 ? 'text-amber-400' : 'text-muted'}`}
              title={`≈${total.toLocaleString()} of ${props.contextWindow.toLocaleString()} tokens${ratio >= 0.8 ? ' (nearly full: start a new chat soon)' : ''}`}
            >
              {ratio >= 0.8 && <TriangleAlert size={12} aria-hidden="true" />}
              <span role="meter" aria-label="Context window used" aria-valuemin={0} aria-valuemax={props.contextWindow} aria-valuenow={total} className="block h-1 w-14 overflow-hidden rounded-full bg-border">
                <span className={`block h-full rounded-full transition-[width] duration-300 ${ratio >= 0.8 ? 'bg-amber-400' : 'bg-accent/70'}`} style={{ width: `${Math.min(100, Math.max(2, ratio * 100))}%` }} />
              </span>
            </span>
          )}
          {props.busy ? (
            <button type="button" onClick={props.onStop} aria-label={t('composer.stop')} className="z-press flex h-9 w-9 items-center justify-center rounded-full bg-fg text-bg">
              <Square size={12} fill="currentColor" />
            </button>
          ) : (
            <button
              type="button"
              onClick={submit}
              disabled={!canSend}
              aria-label={t('composer.send')}
              className="z-press flex h-9 w-9 items-center justify-center rounded-full bg-accent text-on-accent shadow-[0_0_20px_-4px_var(--z-accent)] transition-all duration-200 disabled:bg-border disabled:text-muted disabled:shadow-none"
            >
              <ArrowUp size={18} strokeWidth={2.5} />
            </button>
          )}
        </div>
      </div>
    </div>
  );
}

function Toggle({ on, onClick, Icon, label, title }: { on: boolean; onClick: () => void; Icon: LucideIcon; label: string; title: string }) {
  return (
    <button
      type="button"
      onClick={onClick}
      aria-pressed={on}
      title={title}
      className={`flex items-center gap-1.5 rounded-full px-3 py-1.5 text-xs transition-all duration-200 ${
        on ? 'bg-accent/15 text-accent shadow-[0_0_0_1px_color-mix(in_oklab,var(--z-accent)_35%,transparent)]' : 'text-muted hover:bg-border hover:text-fg'
      }`}
    >
      <Icon size={13} aria-hidden="true" /> {label}
    </button>
  );
}
