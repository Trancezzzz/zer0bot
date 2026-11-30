import { useEffect, useLayoutEffect, useRef, useState } from 'react';
import Markdown from 'react-markdown';
import remarkGfm from 'remark-gfm';
import { ArrowUp, Brain, ChevronDown, Copy, PanelLeft, Square, SquarePen } from 'lucide-react';
import { type BotSummary, type ModelGroup, type StoredMessage, type StoredPart } from '@zer0bot/core';
import { api, useConversation, type LiveReply } from './api';
import { BotAvatar } from './BotAvatar';
import { Ring } from './Ring';

const isMac = navigator.userAgent.includes('Mac');
const SUGGESTIONS = ['Explain a concept like I’m new to it', 'Review this code for bugs', 'Draft a short, friendly email', 'Plan a weekend side project'];
const GAP_MS = 60 * 60_000;

function stamp(ts: number): string {
  const d = new Date(ts);
  const days = (Date.now() - ts) / 86_400_000;
  const time = d.toLocaleTimeString([], { hour: 'numeric', minute: '2-digit' });
  if (days < 1 && d.getDate() === new Date().getDate()) return `Today ${time}`;
  if (days < 7) return `${d.toLocaleDateString([], { weekday: 'long' })} ${time}`;
  return `${d.toLocaleDateString([], { month: 'short', day: 'numeric', year: 'numeric' })} ${time}`;
}

export function ChatPane({
  bot,
  conversationId,
  models,
  sidebarOpen,
  onToggleSidebar,
  onEditBot,
  onNewChat,
  onOpenSettings,
}: {
  bot: BotSummary;
  conversationId: string | null;
  models: ModelGroup[];
  sidebarOpen: boolean;
  onToggleSidebar: () => void;
  onEditBot: () => void;
  onNewChat: () => void;
  onOpenSettings: () => void;
}) {
  const { messages, live, reload } = useConversation(conversationId);
  const [error, setError] = useState<string | null>(null);
  const [model, setModel] = useState<string>('');
  const [think, setThink] = useState(false);
  const scroller = useRef<HTMLDivElement>(null);

  const available = models.flatMap((g) => g.models.map((m) => ({ ref: `${g.providerId}/${m.id}`, group: g, m })));
  const fallbackRef = (bot.defaultModel && available.some((a) => a.ref === bot.defaultModel) ? bot.defaultModel : available[0]?.ref) ?? '';
  const activeRef = available.some((a) => a.ref === model) ? model : fallbackRef;
  const active = available.find((a) => a.ref === activeRef);
  const busy = bot.streaming || live !== null;

  useLayoutEffect(() => {
    const el = scroller.current;
    if (el && el.scrollHeight - el.scrollTop - el.clientHeight < 200) el.scrollTop = el.scrollHeight;
  });

  async function send(text: string) {
    if (!conversationId || !text.trim()) return;
    setError(null);
    try {
      await api.invoke('chat:send', { conversationId, text, model: activeRef || undefined, reasoning: think || undefined });
      await reload();
    } catch (err) {
      setError(err instanceof Error ? err.message.replace(/^Error invoking remote method '[^']+': (Error: )?/, '') : String(err));
    }
  }

  // Stopping by conversation id also works for replies started before this pane mounted.
  const stop = () => conversationId && void api.invoke('chat:stop', { streamId: conversationId });

  return (
    <section aria-label={`Chat with ${bot.name}`} className="flex min-w-0 flex-1 flex-col bg-surface">
      <header className={`drag relative flex h-12 shrink-0 items-center gap-2 px-3 ${!isMac ? 'pr-[150px]' : ''} ${!sidebarOpen && isMac ? 'pl-20' : ''}`}>
        {!sidebarOpen && (
          <HeaderButton label="Show sidebar (Ctrl+B)" onClick={onToggleSidebar}>
            <PanelLeft size={16} />
          </HeaderButton>
        )}
        <button
          type="button"
          onClick={onEditBot}
          title="Edit bot"
          className="no-drag absolute left-1/2 flex -translate-x-1/2 items-center gap-2 rounded-full bg-surface-2 py-1 pl-1 pr-3 text-sm font-semibold transition-colors duration-150 hover:bg-border"
        >
          <BotAvatar bot={bot} size={22} pulse={busy} />
          {bot.name}
        </button>
        <span className="flex-1" />
        <HeaderButton label="New chat with this bot (Ctrl+N)" onClick={onNewChat}>
          <SquarePen size={16} />
        </HeaderButton>
      </header>

      <div ref={scroller} className="min-h-0 flex-1 overflow-y-auto" aria-live="polite" aria-busy={busy}>
        {messages.length === 0 && !live ? (
          <EmptyState bot={bot} onPick={(s) => void send(s)} disabled={!active} />
        ) : (
          <ol className="mx-auto flex max-w-3xl flex-col gap-3 px-6 py-6">
            {messages.map((m, i) => {
              const prev = messages[i - 1];
              const showStamp = !prev || m.createdAt - prev.createdAt > GAP_MS;
              const isLiveTarget = live && i === messages.length - 1 && m.role === 'assistant';
              return (
                <li key={m.id} className="flex flex-col gap-3">
                  {showStamp && <time className="self-center text-xs text-muted">{stamp(m.createdAt)}</time>}
                  <Message message={m} live={isLiveTarget ? live : null} />
                </li>
              );
            })}
          </ol>
        )}
      </div>

      <div className="mx-auto w-full max-w-3xl px-6 pb-5">
        {error && (
          <p role="alert" className="mb-2 rounded-xl border border-red-500/30 bg-red-500/10 px-3 py-2 text-sm text-red-300">
            {error}
          </p>
        )}
        {available.length === 0 ? (
          <div className="flex items-center justify-between gap-3 rounded-2xl border border-border bg-surface-2 px-4 py-3 text-sm">
            <span className="text-muted">No model connected yet. Add an API key or start Ollama / LM Studio.</span>
            <button type="button" onClick={onOpenSettings} className="shrink-0 rounded-full bg-fg px-3 py-1.5 text-xs font-semibold text-bg">
              Connect a model
            </button>
          </div>
        ) : (
          <Composer
            placeholder={`Message ${bot.name}`}
            busy={busy}
            onSend={(t) => void send(t)}
            onStop={stop}
            models={models}
            modelRef={activeRef}
            onModel={setModel}
            canThink={active?.m.reasoning ?? false}
            think={think}
            onThink={() => setThink((t) => !t)}
          />
        )}
      </div>
    </section>
  );
}

function HeaderButton({ label, onClick, children }: { label: string; onClick: () => void; children: React.ReactNode }) {
  return (
    <button
      type="button"
      onClick={onClick}
      aria-label={label}
      title={label}
      className="no-drag inline-flex h-8 w-8 items-center justify-center rounded-full text-muted transition-colors duration-150 hover:bg-surface-2 hover:text-fg"
    >
      {children}
    </button>
  );
}

function EmptyState({ bot, onPick, disabled }: { bot: BotSummary; onPick: (s: string) => void; disabled: boolean }) {
  return (
    <div className="flex h-full flex-col items-center justify-center gap-6 px-6 py-10">
      {bot.builtin && bot.avatar === null ? <Ring size={64} /> : <BotAvatar bot={bot} size={64} />}
      <h1 className="text-2xl font-medium">What are we building today?</h1>
      <ul className="grid w-full max-w-xl grid-cols-1 gap-3 sm:grid-cols-2" aria-label="Suggestions">
        {SUGGESTIONS.map((s) => (
          <li key={s}>
            <button
              type="button"
              disabled={disabled}
              onClick={() => onPick(s)}
              className="w-full rounded-xl border border-border bg-surface-2 px-4 py-3 text-left text-sm text-muted transition-colors duration-150 enabled:hover:bg-border enabled:hover:text-fg disabled:opacity-50"
            >
              {s}
            </button>
          </li>
        ))}
      </ul>
    </div>
  );
}

function Message({ message, live }: { message: StoredMessage; live: LiveReply | null }) {
  const parts: StoredPart[] = live
    ? [...(live.reasoning ? [{ type: 'reasoning' as const, text: live.reasoning }] : []), ...(live.text ? [{ type: 'text' as const, text: live.text }] : []), ...live.extra]
    : message.content;
  const text = parts.map((p) => (p.type === 'text' ? p.text : '')).join('');
  const reasoning = parts.map((p) => (p.type === 'reasoning' ? p.text : '')).join('');
  const notes = parts.filter((p) => p.type === 'notice' || p.type === 'error');

  if (message.role === 'user') {
    return (
      <div className="max-w-[80%] self-end whitespace-pre-wrap break-words rounded-3xl bg-fg px-4 py-2.5 text-[15px] text-bg">{text}</div>
    );
  }

  const model = message.modelId;
  const pending = live !== null && !text && !reasoning;
  return (
    <div className="group flex max-w-[85%] flex-col items-start gap-1 self-start">
      {reasoning && (
        <details className="w-full rounded-2xl border border-border px-4 py-2 text-sm text-muted">
          <summary className="cursor-pointer select-none">Thinking</summary>
          <p className="mt-2 whitespace-pre-wrap">{reasoning}</p>
        </details>
      )}
      {(text || pending) && (
        <div className="markdown rounded-3xl bg-surface-2 px-4 py-2.5 text-[15px] leading-relaxed">
          {pending ? <span className="inline-block h-2 w-2 animate-pulse rounded-full bg-accent" aria-label="Thinking" /> : <Markdown remarkPlugins={[remarkGfm]}>{text}</Markdown>}
        </div>
      )}
      {notes.map((n, i) => (
        <p key={i} role={n.type === 'error' ? 'alert' : undefined} className={`px-2 text-xs ${n.type === 'error' ? 'text-red-400' : 'text-muted'}`}>
          {n.type === 'error' ? '⚠ ' : 'ℹ '}
          {'message' in n ? n.message : ''}
        </p>
      ))}
      {!live && (text || message.usage) && (
        <div className="flex items-center gap-3 px-2 text-[11px] text-muted opacity-0 transition-opacity duration-150 group-focus-within:opacity-100 group-hover:opacity-100">
          {model && <span>{model}</span>}
          {message.usage && (
            <span title={`${message.usage.inputTokens} in · ${message.usage.outputTokens} out`}>
              {message.usage.inputTokens + message.usage.outputTokens} tok
              {message.usage.latencyMs != null && ` · ${(message.usage.latencyMs / 1000).toFixed(1)}s`}
              {message.usage.costUsd != null && ` · $${message.usage.costUsd.toFixed(4)}`}
            </span>
          )}
          {text && (
            <button type="button" onClick={() => void navigator.clipboard.writeText(text)} aria-label="Copy message" className="hover:text-fg">
              <Copy size={12} />
            </button>
          )}
        </div>
      )}
    </div>
  );
}

function Composer(props: {
  placeholder: string;
  busy: boolean;
  onSend: (text: string) => void;
  onStop: () => void;
  models: ModelGroup[];
  modelRef: string;
  onModel: (ref: string) => void;
  canThink: boolean;
  think: boolean;
  onThink: () => void;
}) {
  const [text, setText] = useState('');
  const ta = useRef<HTMLTextAreaElement>(null);

  useLayoutEffect(() => {
    const el = ta.current;
    if (!el) return;
    el.style.height = 'auto';
    el.style.height = `${Math.min(el.scrollHeight, 240)}px`;
  }, [text]);

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => e.key === 'Escape' && props.busy && props.onStop();
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  });

  const submit = () => {
    if (!text.trim() || props.busy) return;
    props.onSend(text);
    setText('');
  };

  return (
    <div className="rounded-[26px] border border-border bg-surface-2 p-2 transition-colors duration-150 focus-within:border-muted">
      <label htmlFor="composer" className="sr-only">{props.placeholder}</label>
      <textarea
        id="composer"
        ref={ta}
        rows={1}
        value={text}
        autoFocus
        onChange={(e) => setText(e.target.value)}
        onKeyDown={(e) => {
          if (e.key === 'Enter' && !e.shiftKey && !e.nativeEvent.isComposing) {
            e.preventDefault();
            submit();
          }
        }}
        placeholder={props.placeholder}
        className="block max-h-60 w-full resize-none bg-transparent px-3 py-2 text-[15px] outline-none placeholder:text-muted"
      />
      <div className="flex items-center gap-1 px-1">
        <div className="relative">
          <label htmlFor="model-picker" className="sr-only">Model</label>
          <select
            id="model-picker"
            value={props.modelRef}
            onChange={(e) => props.onModel(e.target.value)}
            className="max-w-56 appearance-none truncate rounded-full bg-transparent py-1.5 pl-3 pr-7 text-xs text-muted outline-none transition-colors duration-150 hover:bg-border hover:text-fg"
          >
            {props.models.map((g) => (
              <optgroup key={g.providerId} label={`${g.providerName}${g.local ? ' · local' : ''}${g.error ? ' (unavailable)' : ''}`}>
                {g.models.map((m) => (
                  <option key={m.id} value={`${g.providerId}/${m.id}`}>
                    {m.displayName}
                  </option>
                ))}
              </optgroup>
            ))}
          </select>
          <ChevronDown size={12} aria-hidden="true" className="pointer-events-none absolute right-2.5 top-1/2 -translate-y-1/2 text-muted" />
        </div>
        {props.canThink && (
          <button
            type="button"
            onClick={props.onThink}
            aria-pressed={props.think}
            className={`flex items-center gap-1.5 rounded-full px-3 py-1.5 text-xs transition-colors duration-150 ${
              props.think ? 'bg-accent/15 text-accent' : 'text-muted hover:bg-border hover:text-fg'
            }`}
          >
            <Brain size={13} aria-hidden="true" /> Think
          </button>
        )}
        <span className="flex-1" />
        {props.busy ? (
          <button type="button" onClick={props.onStop} aria-label="Stop (Esc)" className="flex h-9 w-9 items-center justify-center rounded-full bg-fg text-bg">
            <Square size={13} fill="currentColor" />
          </button>
        ) : (
          <button
            type="button"
            onClick={submit}
            disabled={!text.trim()}
            aria-label="Send"
            className="flex h-9 w-9 items-center justify-center rounded-full bg-fg text-bg transition-opacity duration-150 disabled:opacity-30"
          >
            <ArrowUp size={18} />
          </button>
        )}
      </div>
    </div>
  );
}
