import { useEffect, useLayoutEffect, useRef, useState } from 'react';
import {
  ArrowUp, Brain, Check, ChevronLeft, ChevronRight, Copy, Info, PanelLeft, Pencil, RefreshCw, Square, SquarePen, TriangleAlert, X,
} from 'lucide-react';
import type { BotSummary, ModelGroup, StoredMessage, StoredPart } from '@zer0bot/core';
import { api, useConversation, type LiveReply } from './api';
import { BotAvatar } from './BotAvatar';
import { HistoryMenu } from './HistoryMenu';
import { Markdown } from './Markdown';
import { ModelPicker } from './ModelPicker';
import { Ring } from './Ring';

const isMac = navigator.userAgent.includes('Mac');
const SUGGESTIONS = ['Explain a concept like I’m new to it', 'Review this code for bugs', 'Draft a short, friendly email', 'Plan a weekend side project'];
const GAP_MS = 60 * 60_000;
/** Rough token estimate (≈4 chars/token) for the context bar; providers report exact usage after. */
const estimateTokens = (s: string) => Math.ceil(s.length / 4);
const textOf = (parts: StoredPart[]) => parts.map((p) => (p.type === 'text' ? p.text : '')).join('');

function stamp(ts: number): string {
  const d = new Date(ts);
  const days = (Date.now() - ts) / 86_400_000;
  const time = d.toLocaleTimeString([], { hour: 'numeric', minute: '2-digit' });
  if (days < 1 && d.getDate() === new Date().getDate()) return `Today ${time}`;
  if (days < 7) return `${d.toLocaleDateString([], { weekday: 'long' })} ${time}`;
  return `${d.toLocaleDateString([], { month: 'short', day: 'numeric', year: 'numeric' })} ${time}`;
}

export function ChatPane(props: {
  bot: BotSummary;
  conversationId: string | null;
  models: ModelGroup[];
  sidebarOpen: boolean;
  modelPickerSignal: number;
  onToggleSidebar: () => void;
  onEditBot: () => void;
  onNewChat: () => void;
  onOpenConversation: (id: string) => void;
  onCurrentDeleted: () => void;
  onOpenSettings: () => void;
}) {
  const { bot, conversationId, models } = props;
  const { messages, live, reload } = useConversation(conversationId);
  const [error, setError] = useState<string | null>(null);
  const [model, setModel] = useState('');
  const [think, setThink] = useState(false);
  const [editingId, setEditingId] = useState<string | null>(null);
  const scroller = useRef<HTMLDivElement>(null);

  const available = models.flatMap((g) => g.models.map((m) => ({ ref: `${g.providerId}/${m.id}`, m })));
  const fallbackRef = (bot.defaultModel && available.some((a) => a.ref === bot.defaultModel) ? bot.defaultModel : available[0]?.ref) ?? '';
  const activeRef = available.some((a) => a.ref === model) ? model : fallbackRef;
  const active = available.find((a) => a.ref === activeRef)?.m;
  const busy = bot.streaming || live !== null;

  useLayoutEffect(() => {
    const el = scroller.current;
    if (el && el.scrollHeight - el.scrollTop - el.clientHeight < 200) el.scrollTop = el.scrollHeight;
  });

  async function send(input: { text?: string; parentId?: string | null; replyTo?: string }) {
    if (!conversationId) return;
    setError(null);
    try {
      await api.invoke('chat:send', { conversationId, ...input, model: activeRef || undefined, reasoning: think || undefined });
      await reload();
    } catch (err) {
      setError(err instanceof Error ? err.message.replace(/^Error invoking remote method '[^']+': (Error: )?/, '') : String(err));
    }
  }

  const switchTo = async (messageId: string) => {
    if (!conversationId) return;
    await api.invoke('conversations:switchBranch', { conversationId, messageId });
    await reload();
  };

  // Stopping by conversation id also works for replies started before this pane mounted.
  const stop = () => conversationId && void api.invoke('chat:stop', { streamId: conversationId });

  const used = estimateTokens(bot.systemPrompt) + messages.reduce((n, m) => n + estimateTokens(textOf(m.content)), 0) + estimateTokens(live?.text ?? '');

  return (
    <section aria-label={`Chat with ${bot.name}`} className="flex min-w-0 flex-1 flex-col bg-surface">
      <header className={`drag relative flex h-12 shrink-0 items-center gap-1 px-3 ${!isMac ? 'pr-[150px]' : ''} ${!props.sidebarOpen && isMac ? 'pl-20' : ''}`}>
        {!props.sidebarOpen && (
          <HeaderButton label="Show sidebar (Ctrl+B)" onClick={props.onToggleSidebar}>
            <PanelLeft size={16} />
          </HeaderButton>
        )}
        <button
          type="button"
          onClick={props.onEditBot}
          title="Edit bot"
          className="no-drag absolute left-1/2 flex -translate-x-1/2 items-center gap-2 rounded-full bg-surface-2 py-1 pl-1 pr-3 text-sm font-semibold transition-colors duration-150 hover:bg-border"
        >
          <BotAvatar bot={bot} size={22} pulse={busy} />
          {bot.name}
        </button>
        <span className="flex-1" />
        <HistoryMenu botId={bot.id} currentId={conversationId} onOpen={props.onOpenConversation} onCurrentDeleted={props.onCurrentDeleted} />
        <HeaderButton label="New chat (Ctrl+N)" onClick={props.onNewChat}>
          <SquarePen size={16} />
        </HeaderButton>
      </header>

      <div ref={scroller} className="min-h-0 flex-1 overflow-y-auto" aria-busy={busy}>
        {messages.length === 0 && !live ? (
          <EmptyState bot={bot} onPick={(text) => void send({ text })} disabled={!active} />
        ) : (
          <ol className="mx-auto flex max-w-3xl flex-col gap-3 px-6 py-6" aria-live="polite">
            {messages.map((m, i) => {
              const prev = messages[i - 1];
              const isLive = live !== null && i === messages.length - 1 && m.role === 'assistant';
              return (
                <li key={m.id} className="flex flex-col gap-3">
                  {(!prev || m.createdAt - prev.createdAt > GAP_MS) && <time className="self-center text-xs text-muted">{stamp(m.createdAt)}</time>}
                  {m.role === 'user' ? (
                    <UserMessage
                      message={m}
                      editing={editingId === m.id}
                      disabled={busy}
                      onEdit={() => setEditingId(m.id)}
                      onCancel={() => setEditingId(null)}
                      onSubmit={(text) => {
                        setEditingId(null);
                        void send({ text, parentId: m.parentId });
                      }}
                      onSwitch={(id) => void switchTo(id)}
                    />
                  ) : (
                    <AssistantMessage
                      message={m}
                      live={isLive ? live : null}
                      disabled={busy}
                      onRegenerate={() => m.parentId && void send({ replyTo: m.parentId })}
                      onSwitch={(id) => void switchTo(id)}
                    />
                  )}
                </li>
              );
            })}
          </ol>
        )}
      </div>

      <div className="mx-auto w-full max-w-3xl px-6 pb-5">
        {error && (
          <p role="alert" className="mb-2 flex items-start gap-2 rounded-xl border border-red-500/30 bg-red-500/10 px-3 py-2 text-sm text-red-300">
            <TriangleAlert size={15} className="mt-0.5 shrink-0" aria-hidden="true" />
            <span className="flex-1">{error}</span>
            <button type="button" onClick={() => setError(null)} aria-label="Dismiss error"><X size={14} /></button>
          </p>
        )}
        {available.length === 0 ? (
          <div className="flex items-center justify-between gap-3 rounded-2xl border border-border bg-surface-2 px-4 py-3 text-sm">
            <span className="text-muted">No model connected yet. Add an API key or start a local model server.</span>
            <button type="button" onClick={props.onOpenSettings} className="shrink-0 rounded-full bg-fg px-3 py-1.5 text-xs font-semibold text-bg">
              Connect a model
            </button>
          </div>
        ) : (
          <Composer
            placeholder={`Message ${bot.name}`}
            busy={busy}
            onSend={(text) => void send({ text })}
            onStop={stop}
            picker={<ModelPicker models={models} value={activeRef} onChange={setModel} openSignal={props.modelPickerSignal} />}
            canThink={active?.reasoning ?? false}
            think={think}
            onThink={() => setThink((t) => !t)}
            onEditLast={() => {
              const lastUser = [...messages].reverse().find((m) => m.role === 'user');
              if (lastUser && !busy) setEditingId(lastUser.id);
            }}
            used={used}
            contextWindow={active?.contextWindow}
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
      {bot.avatar === null ? <Ring size={64} /> : <BotAvatar bot={bot} size={64} />}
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

/** ← 2/3 → between versions of a message. */
function BranchNav({ message, onSwitch, disabled }: { message: StoredMessage; onSwitch: (id: string) => void; disabled: boolean }) {
  const n = message.siblingIds.length;
  if (n < 2) return null;
  const i = message.siblingIds.indexOf(message.id);
  const go = (d: number) => {
    const id = message.siblingIds[i + d];
    if (id) onSwitch(id);
  };
  return (
    <span className="flex items-center gap-0.5 text-[11px] text-muted" role="group" aria-label="Versions">
      <button type="button" disabled={disabled || i === 0} onClick={() => go(-1)} aria-label="Previous version" className="rounded p-0.5 hover:text-fg disabled:opacity-30">
        <ChevronLeft size={13} />
      </button>
      <span>{i + 1}/{n}</span>
      <button type="button" disabled={disabled || i === n - 1} onClick={() => go(1)} aria-label="Next version" className="rounded p-0.5 hover:text-fg disabled:opacity-30">
        <ChevronRight size={13} />
      </button>
    </span>
  );
}

function ActionButton({ label, onClick, disabled, children }: { label: string; onClick: () => void; disabled?: boolean; children: React.ReactNode }) {
  return (
    <button type="button" onClick={onClick} disabled={disabled} aria-label={label} title={label} className="rounded p-1 hover:bg-surface-2 hover:text-fg disabled:opacity-30">
      {children}
    </button>
  );
}

function CopyButton({ text }: { text: string }) {
  const [done, setDone] = useState(false);
  return (
    <ActionButton
      label={done ? 'Copied' : 'Copy'}
      onClick={() => {
        void navigator.clipboard.writeText(text);
        setDone(true);
        setTimeout(() => setDone(false), 1200);
      }}
    >
      {done ? <Check size={13} /> : <Copy size={13} />}
    </ActionButton>
  );
}

function UserMessage(props: {
  message: StoredMessage;
  editing: boolean;
  disabled: boolean;
  onEdit: () => void;
  onCancel: () => void;
  onSubmit: (text: string) => void;
  onSwitch: (id: string) => void;
}) {
  const text = textOf(props.message.content);
  const [draft, setDraft] = useState(text);
  const submit = () => draft.trim() && props.onSubmit(draft);

  if (props.editing) {
    return (
      <form
        className="flex w-full max-w-[80%] flex-col gap-2 self-end rounded-3xl border border-border bg-surface-2 p-3"
        onSubmit={(e) => {
          e.preventDefault();
          submit();
        }}
      >
        <label htmlFor={`edit-${props.message.id}`} className="sr-only">Edit message</label>
        <textarea
          id={`edit-${props.message.id}`}
          autoFocus
          rows={Math.min(10, draft.split('\n').length + 1)}
          value={draft}
          onChange={(e) => setDraft(e.target.value)}
          onKeyDown={(e) => {
            if (e.key === 'Escape') props.onCancel();
            if (e.key === 'Enter' && !e.shiftKey) {
              e.preventDefault();
              submit();
            }
          }}
          className="w-full resize-none bg-transparent px-1 text-[15px] outline-none"
        />
        <div className="flex justify-end gap-2">
          <button type="button" onClick={props.onCancel} className="rounded-full px-3 py-1.5 text-xs text-muted hover:text-fg">Cancel</button>
          <button type="submit" className="rounded-full bg-fg px-3 py-1.5 text-xs font-semibold text-bg">Send</button>
        </div>
      </form>
    );
  }

  return (
    <div className="group flex max-w-[80%] flex-col items-end gap-1 self-end">
      <div className="whitespace-pre-wrap break-words rounded-3xl bg-fg px-4 py-2.5 text-[15px] text-bg">{text}</div>
      <div className="flex items-center gap-1 px-1 text-muted">
        <BranchNav message={props.message} onSwitch={props.onSwitch} disabled={props.disabled} />
        <span className="flex items-center gap-1 opacity-0 transition-opacity duration-150 group-focus-within:opacity-100 group-hover:opacity-100">
          <ActionButton label="Edit and resend" onClick={props.onEdit} disabled={props.disabled}>
            <Pencil size={13} />
          </ActionButton>
          <CopyButton text={text} />
        </span>
      </div>
    </div>
  );
}

function AssistantMessage(props: { message: StoredMessage; live: LiveReply | null; disabled: boolean; onRegenerate: () => void; onSwitch: (id: string) => void }) {
  const { message, live } = props;
  const parts: StoredPart[] = live
    ? [...(live.reasoning ? [{ type: 'reasoning' as const, text: live.reasoning }] : []), ...(live.text ? [{ type: 'text' as const, text: live.text }] : []), ...live.extra]
    : message.content;
  const text = textOf(parts);
  const reasoning = parts.map((p) => (p.type === 'reasoning' ? p.text : '')).join('');
  const notes = parts.filter((p): p is Extract<StoredPart, { type: 'notice' | 'error' }> => p.type === 'notice' || p.type === 'error');
  const pending = live !== null && !text && !reasoning;
  const u = message.usage;

  return (
    <div className="group flex w-full max-w-[85%] flex-col items-start gap-1 self-start">
      {reasoning && (
        <details className="w-full rounded-2xl border border-border px-4 py-2 text-sm text-muted" open={live !== null && !text}>
          <summary className="flex cursor-pointer select-none items-center gap-2">
            <Brain size={14} aria-hidden="true" /> {live !== null && !text ? 'Thinking…' : 'Thought process'}
          </summary>
          <p className="mt-2 whitespace-pre-wrap">{reasoning}</p>
        </details>
      )}
      {(text || pending) && (
        <div className="markdown max-w-full rounded-3xl bg-surface-2 px-4 py-2.5 text-[15px] leading-relaxed">
          {pending ? (
            <span className="flex items-center gap-2 text-sm text-muted"><Ring size={16} pulse /> Thinking…</span>
          ) : (
            <Markdown text={text} streaming={live !== null} />
          )}
        </div>
      )}
      {notes.map((n, i) => (
        <p key={i} role={n.type === 'error' ? 'alert' : undefined} className={`flex items-start gap-1.5 px-2 text-xs ${n.type === 'error' ? 'text-red-400' : 'text-muted'}`}>
          {n.type === 'error' ? <TriangleAlert size={13} className="mt-px shrink-0" aria-hidden="true" /> : <Info size={13} className="mt-px shrink-0" aria-hidden="true" />}
          {n.message}
        </p>
      ))}
      {!live && (
        <div className="flex items-center gap-1 px-1 text-[11px] text-muted">
          <BranchNav message={message} onSwitch={props.onSwitch} disabled={props.disabled} />
          <span className="flex items-center gap-1 opacity-0 transition-opacity duration-150 group-focus-within:opacity-100 group-hover:opacity-100">
            {text && <CopyButton text={text} />}
            <ActionButton label="Regenerate" onClick={props.onRegenerate} disabled={props.disabled}>
              <RefreshCw size={13} />
            </ActionButton>
            {message.modelId && <span className="ml-1">{message.modelId}</span>}
            {u && (
              <span title={`${u.inputTokens} tokens in · ${u.outputTokens} tokens out`}>
                · {u.inputTokens + u.outputTokens} tok
                {u.latencyMs != null && ` · ${(u.latencyMs / 1000).toFixed(1)}s`}
                {u.costUsd != null && ` · $${u.costUsd.toFixed(4)}`}
              </span>
            )}
          </span>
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
  picker: React.ReactNode;
  canThink: boolean;
  think: boolean;
  onThink: () => void;
  onEditLast: () => void;
  used: number;
  contextWindow?: number;
}) {
  const [text, setText] = useState('');
  const ta = useRef<HTMLTextAreaElement>(null);
  const { busy, onStop } = props;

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

  const submit = () => {
    if (!text.trim() || props.busy) return;
    props.onSend(text);
    setText('');
  };

  const total = props.used + Math.ceil(text.length / 4);
  const ratio = props.contextWindow ? total / props.contextWindow : 0;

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
          } else if (e.key === 'ArrowUp' && !text) {
            e.preventDefault();
            props.onEditLast();
          }
        }}
        placeholder={props.placeholder}
        className="block max-h-60 w-full resize-none bg-transparent px-3 py-2 text-[15px] outline-none placeholder:text-muted"
      />
      <div className="flex items-center gap-1 px-1">
        {props.picker}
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
        {props.contextWindow && (
          <span
            className={`mr-2 flex items-center gap-1.5 text-[11px] ${ratio >= 0.8 ? 'text-amber-400' : 'text-muted'}`}
            title={`≈${total.toLocaleString()} of ${props.contextWindow.toLocaleString()} tokens${ratio >= 0.8 ? ' (nearly full: start a new chat soon)' : ''}`}
          >
            {ratio >= 0.8 && <TriangleAlert size={12} aria-hidden="true" />}
            <span
              role="meter"
              aria-label="Context window used"
              aria-valuemin={0}
              aria-valuemax={props.contextWindow}
              aria-valuenow={total}
              className="block h-1 w-14 overflow-hidden rounded-full bg-border"
            >
              <span className={`block h-full ${ratio >= 0.8 ? 'bg-amber-400' : 'bg-muted'}`} style={{ width: `${Math.min(100, Math.max(2, ratio * 100))}%` }} />
            </span>
          </span>
        )}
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
