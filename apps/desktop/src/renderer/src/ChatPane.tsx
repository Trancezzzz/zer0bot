import { useEffect, useLayoutEffect, useRef, useState } from 'react';
import {
  ArrowUp, Brain, Check, ChevronLeft, ChevronRight, Copy, House, Info, Paperclip, PanelLeft, Pencil, RefreshCw, Square, SquarePen, TriangleAlert, Upload, X,
} from 'lucide-react';
import { suggestionsFor, type BotSummary, type ModelGroup, type StoredMessage, type StoredPart } from '@zer0bot/core';
import { api, useConversation, type LiveReply } from './api';
import { AttachmentTray, filesFrom, MessageAttachments, useAttachments, type Attachments } from './Attachments';
import { BotAvatar } from './BotAvatar';
import { HistoryMenu } from './HistoryMenu';
import { Markdown } from './Markdown';
import { ModelPicker } from './ModelPicker';
import { Ring } from './Ring';

const isMac = navigator.userAgent.includes('Mac');
const GAP_MS = 60 * 60_000;
/** Rough token estimate (≈4 chars/token) for the context meter; providers report exact usage after. */
const estimateTokens = (s: string) => Math.ceil(s.length / 4);
const textOf = (parts: StoredPart[]) => parts.map((p) => (p.type === 'text' ? p.text : '')).join('');
const partsTokens = (parts: StoredPart[]) =>
  parts.reduce((n, p) => n + (p.type === 'text' ? estimateTokens(p.text) : p.type === 'file' ? estimateTokens(p.text) : p.type === 'image_ref' ? 1000 : 0), 0);
export const cleanError = (err: unknown) => (err instanceof Error ? err.message : String(err)).replace(/^Error invoking remote method '[^']+': (Error: )?/, '');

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
  prefill: { text: string; n: number } | null;
  onToggleSidebar: () => void;
  onEditBot: () => void;
  onNewChat: () => void;
  onOpenConversation: (id: string) => void;
  onCurrentDeleted: () => void;
  onOpenSettings: () => void;
}) {
  const { bot, conversationId, models } = props;
  const { messages, live, info, reload } = useConversation(conversationId);
  const [error, setError] = useState<string | null>(null);
  const [model, setModel] = useState('');
  const [think, setThink] = useState(false);
  const [editingId, setEditingId] = useState<string | null>(null);
  const [dragging, setDragging] = useState(false);
  const attachments = useAttachments();
  const scroller = useRef<HTMLDivElement>(null);

  const available = models.flatMap((g) => g.models.map((m) => ({ ref: `${g.providerId}/${m.id}`, m })));
  const fallbackRef = (bot.defaultModel && available.some((a) => a.ref === bot.defaultModel) ? bot.defaultModel : available[0]?.ref) ?? '';
  const activeRef = available.some((a) => a.ref === model) ? model : fallbackRef;
  const active = available.find((a) => a.ref === activeRef)?.m;
  const busy = bot.streaming || live !== null;

  useLayoutEffect(() => {
    const el = scroller.current;
    if (el && el.scrollHeight - el.scrollTop - el.clientHeight < 240) el.scrollTop = el.scrollHeight;
  });

  async function send(input: { text?: string; parentId?: string | null; replyTo?: string }, withAttachments = false) {
    if (!conversationId) return;
    setError(null);
    try {
      await api.invoke('chat:send', {
        conversationId,
        ...input,
        model: activeRef || undefined,
        reasoning: think || undefined,
        ...(withAttachments && attachments.items.length && { attachments: attachments.payload() }),
      });
      if (withAttachments) attachments.clear();
      await reload();
    } catch (err) {
      setError(cleanError(err));
    }
  }

  const switchTo = async (messageId: string) => {
    if (!conversationId) return;
    await api.invoke('conversations:switchBranch', { conversationId, messageId });
    await reload();
  };

  // Stopping by conversation id also works for replies started before this pane mounted.
  const stop = () => conversationId && void api.invoke('chat:stop', { streamId: conversationId });

  const used = estimateTokens(bot.systemPrompt) + messages.reduce((n, m) => n + partsTokens(m.content), 0) + estimateTokens(live?.text ?? '');

  return (
    <section
      aria-label={`Chat with ${bot.name}`}
      className="relative flex min-w-0 flex-1 flex-col overflow-hidden bg-surface"
      onDragEnter={(e) => {
        if (e.dataTransfer.types.includes('Files')) setDragging(true);
      }}
      onDragOver={(e) => {
        if (e.dataTransfer.types.includes('Files')) e.preventDefault();
      }}
      onDragLeave={(e) => {
        if (!e.currentTarget.contains(e.relatedTarget as Node)) setDragging(false);
      }}
      onDrop={(e) => {
        e.preventDefault();
        setDragging(false);
        void attachments.add(filesFrom(e.dataTransfer));
      }}
    >
      <div aria-hidden="true" className="z-glow pointer-events-none absolute inset-x-0 top-0 h-72" />

      <header
        className={`drag absolute inset-x-0 top-0 z-10 flex h-12 items-center gap-1 border-b border-border/50 bg-surface/70 px-3 backdrop-blur-xl ${!isMac ? 'pr-[150px]' : ''} ${!props.sidebarOpen && isMac ? 'pl-20' : ''}`}
      >
        {!props.sidebarOpen && (
          <HeaderButton label="Show sidebar (Ctrl+B)" onClick={props.onToggleSidebar}>
            <PanelLeft size={16} />
          </HeaderButton>
        )}
        <button
          type="button"
          onClick={props.onEditBot}
          title="Edit bot"
          className="no-drag absolute left-1/2 flex -translate-x-1/2 items-center gap-2 rounded-full border border-border/60 bg-surface-2/80 py-1 pl-1 pr-3 text-sm font-semibold shadow-sm transition-all duration-200 hover:border-border hover:bg-surface-2"
        >
          <BotAvatar bot={bot} size={22} pulse={busy} />
          {bot.name}
          {info?.localOnly && messages.length > 0 && (
            <span title="Local only: this chat never left your computer" className="flex items-center gap-1 rounded-full bg-accent/10 px-1.5 py-0.5 text-[10px] font-medium text-accent">
              <House size={10} aria-hidden="true" /> Local
            </span>
          )}
        </button>
        <span className="flex-1" />
        <HistoryMenu botId={bot.id} currentId={conversationId} onOpen={props.onOpenConversation} onCurrentDeleted={props.onCurrentDeleted} />
        <HeaderButton label="New chat (Ctrl+N)" onClick={props.onNewChat}>
          <SquarePen size={16} />
        </HeaderButton>
      </header>

      <div ref={scroller} className="z-scroll relative min-h-0 flex-1 overflow-y-auto pt-12" aria-busy={busy}>
        {messages.length === 0 && !live ? (
          <EmptyState bot={bot} onPick={(text) => void send({ text })} disabled={!active} />
        ) : (
          <ol className="mx-auto flex max-w-3xl flex-col gap-4 px-6 py-8" aria-live="polite">
            {messages.map((m, i) => {
              const prev = messages[i - 1];
              const isLive = live !== null && i === messages.length - 1 && m.role === 'assistant';
              return (
                <li key={m.id} className="z-msg-in flex flex-col gap-3">
                  {(!prev || m.createdAt - prev.createdAt > GAP_MS) && (
                    <time className="self-center rounded-full bg-surface-2/60 px-3 py-1 text-[11px] font-medium text-muted">{stamp(m.createdAt)}</time>
                  )}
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

      <div className="relative mx-auto w-full max-w-3xl px-6 pb-5 pt-2">
        {error && (
          <p role="alert" className="z-pop-in mb-2 flex items-start gap-2 rounded-xl border border-red-500/30 bg-red-500/10 px-3 py-2 text-sm text-red-300">
            <TriangleAlert size={15} className="mt-0.5 shrink-0" aria-hidden="true" />
            <span className="flex-1">{error}</span>
            <button type="button" onClick={() => setError(null)} aria-label="Dismiss error">
              <X size={14} />
            </button>
          </p>
        )}
        {available.length === 0 ? (
          <div className="z-pop-in flex items-center justify-between gap-3 rounded-2xl border border-border bg-surface-2 px-4 py-3 text-sm">
            <span className="text-muted">No model connected yet. Add an API key, start a local server, or download a model.</span>
            <button type="button" onClick={props.onOpenSettings} className="z-press shrink-0 rounded-full bg-accent px-3.5 py-1.5 text-xs font-semibold text-[#0A0A0B]">
              Connect a model
            </button>
          </div>
        ) : (
          <Composer
            placeholder={`Message ${bot.name}`}
            busy={busy}
            attachments={attachments}
            prefill={props.prefill}
            onSend={(text) => void send({ text: text || undefined }, true)}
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

      {dragging && (
        <div className="z-fade-in pointer-events-none absolute inset-3 z-30 flex flex-col items-center justify-center gap-3 rounded-3xl border-2 border-dashed border-accent/60 bg-surface/80 backdrop-blur-md">
          <Upload size={28} className="text-accent" aria-hidden="true" />
          <p className="text-sm font-medium">Drop to attach</p>
          <p className="text-xs text-muted">Images, PDFs, Word documents, text and code</p>
        </div>
      )}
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
    <div className="flex h-full flex-col items-center justify-center gap-7 px-6 py-10">
      <div className="z-breathe">{bot.avatar === null ? <Ring size={72} /> : <BotAvatar bot={bot} size={72} />}</div>
      <div className="z-fade-up flex flex-col items-center gap-2 text-center">
        <h1 className="text-[28px] font-semibold tracking-tight">What are we building today?</h1>
        <p className="max-w-md text-sm text-muted">{bot.builtin ? `${bot.name} is ready.` : `Chatting with ${bot.name}.`} Pick a starter or type your own.</p>
      </div>
      <ul className="grid w-full max-w-xl grid-cols-1 gap-2.5 sm:grid-cols-2" aria-label="Suggestions">
        {suggestionsFor(bot).map((s, i) => (
          <li key={s} className="z-fade-up" style={{ animationDelay: `${80 + i * 50}ms` }}>
            <button
              type="button"
              disabled={disabled}
              onClick={() => onPick(s)}
              className="group w-full rounded-2xl border border-border/70 bg-surface-2/60 px-4 py-3 text-left text-sm text-muted transition-all duration-200 enabled:hover:-translate-y-0.5 enabled:hover:border-border enabled:hover:bg-surface-2 enabled:hover:text-fg enabled:hover:shadow-lg disabled:opacity-50"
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
    <span className="flex items-center gap-0.5 text-[11px] tabular-nums text-muted" role="group" aria-label="Versions">
      <button type="button" disabled={disabled || i === 0} onClick={() => go(-1)} aria-label="Previous version" className="rounded p-0.5 hover:text-fg disabled:opacity-30">
        <ChevronLeft size={13} />
      </button>
      <span>
        {i + 1}/{n}
      </span>
      <button type="button" disabled={disabled || i === n - 1} onClick={() => go(1)} aria-label="Next version" className="rounded p-0.5 hover:text-fg disabled:opacity-30">
        <ChevronRight size={13} />
      </button>
    </span>
  );
}

function ActionButton({ label, onClick, disabled, children }: { label: string; onClick: () => void; disabled?: boolean; children: React.ReactNode }) {
  return (
    <button
      type="button"
      onClick={onClick}
      disabled={disabled}
      aria-label={label}
      title={label}
      className="rounded-md p-1 transition-colors duration-150 hover:bg-surface-2 hover:text-fg disabled:opacity-30"
    >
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
      {done ? <Check size={13} className="text-accent" /> : <Copy size={13} />}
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
        className="z-pop-in flex w-full max-w-[80%] flex-col gap-2 self-end rounded-3xl border border-accent/40 bg-surface-2 p-3 shadow-lg"
        onSubmit={(e) => {
          e.preventDefault();
          submit();
        }}
      >
        <label htmlFor={`edit-${props.message.id}`} className="sr-only">
          Edit message
        </label>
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
          <button type="button" onClick={props.onCancel} className="rounded-full px-3 py-1.5 text-xs text-muted hover:text-fg">
            Cancel
          </button>
          <button type="submit" className="z-press rounded-full bg-accent px-3 py-1.5 text-xs font-semibold text-[#0A0A0B]">
            Send
          </button>
        </div>
      </form>
    );
  }

  return (
    <div className="group flex max-w-[80%] flex-col items-end gap-1.5 self-end">
      <MessageAttachments parts={props.message.content} />
      {text && <div className="z-user-bubble whitespace-pre-wrap break-words rounded-3xl rounded-br-lg px-4 py-2.5 text-[15px]">{text}</div>}
      <div className="flex items-center gap-1 px-1 text-muted">
        <BranchNav message={props.message} onSwitch={props.onSwitch} disabled={props.disabled} />
        <span className="flex items-center gap-1 opacity-0 transition-opacity duration-200 group-focus-within:opacity-100 group-hover:opacity-100">
          {text && (
            <ActionButton label="Edit and resend" onClick={props.onEdit} disabled={props.disabled}>
              <Pencil size={13} />
            </ActionButton>
          )}
          {text && <CopyButton text={text} />}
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
    <div className="group flex w-full max-w-[85%] flex-col items-start gap-1.5 self-start">
      {reasoning && (
        <details className="w-full rounded-2xl border border-border/70 bg-surface-2/40 px-4 py-2 text-sm text-muted" open={live !== null && !text}>
          <summary className="flex cursor-pointer select-none items-center gap-2">
            <Brain size={14} aria-hidden="true" className={live !== null && !text ? 'z-pulse text-accent' : ''} />
            {live !== null && !text ? <span className="z-shimmer">Thinking…</span> : 'Thought process'}
          </summary>
          <p className="mt-2 whitespace-pre-wrap">{reasoning}</p>
        </details>
      )}
      {(text || pending) && (
        <div className="z-assistant-bubble markdown max-w-full rounded-3xl rounded-bl-lg px-4 py-2.5 text-[15px] leading-relaxed">
          {pending ? (
            <span className="flex items-center gap-1 py-1.5" role="status" aria-label="Thinking">
              <span className="z-dot" />
              <span className="z-dot" style={{ animationDelay: '150ms' }} />
              <span className="z-dot" style={{ animationDelay: '300ms' }} />
            </span>
          ) : (
            <div className={live !== null ? 'z-streaming' : undefined}>
              <Markdown text={text} streaming={live !== null} />
            </div>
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
          <span className="flex items-center gap-1 opacity-0 transition-opacity duration-200 group-focus-within:opacity-100 group-hover:opacity-100">
            {text && <CopyButton text={text} />}
            <ActionButton label="Regenerate" onClick={props.onRegenerate} disabled={props.disabled}>
              <RefreshCw size={13} />
            </ActionButton>
            {message.modelId && <span className="ml-1">{message.modelId}</span>}
            {u && (
              <span title={`${u.inputTokens} tokens in · ${u.outputTokens} tokens out`} className="tabular-nums">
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
  attachments: Attachments;
  prefill: { text: string; n: number } | null;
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
  const [seenPrefill, setSeenPrefill] = useState(props.prefill?.n ?? 0);
  const ta = useRef<HTMLTextAreaElement>(null);
  const fileInput = useRef<HTMLInputElement>(null);
  const { busy, onStop, attachments: a } = props;

  // Deep links and "Open in full window" prefill the composer (never auto-send).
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

  const canSend = (text.trim() || a.items.length) && !a.busy && !busy;
  const submit = () => {
    if (!canSend) return;
    props.onSend(text);
    setText('');
  };

  const total = props.used + Math.ceil(text.length / 4);
  const ratio = props.contextWindow ? total / props.contextWindow : 0;

  return (
    <div className="z-composer rounded-[26px] border border-border bg-surface-2/90 p-2 backdrop-blur-xl transition-all duration-200 focus-within:border-accent/40">
      <AttachmentTray a={a} />
      <label htmlFor="composer" className="sr-only">
        {props.placeholder}
      </label>
      <textarea
        id="composer"
        ref={ta}
        rows={1}
        value={text}
        autoFocus
        onChange={(e) => setText(e.target.value)}
        onPaste={(e) => {
          const files = filesFrom(e.clipboardData);
          if (files.length) {
            e.preventDefault();
            void a.add(files);
          }
        }}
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
          aria-label="Attach files"
          title="Attach files (or drop / paste them)"
          className="flex h-8 w-8 items-center justify-center rounded-full text-muted transition-colors duration-150 hover:bg-border hover:text-fg"
        >
          <Paperclip size={15} />
        </button>
        {props.picker}
        {props.canThink && (
          <button
            type="button"
            onClick={props.onThink}
            aria-pressed={props.think}
            className={`flex items-center gap-1.5 rounded-full px-3 py-1.5 text-xs transition-all duration-200 ${
              props.think ? 'bg-accent/15 text-accent shadow-[0_0_0_1px_color-mix(in_oklab,var(--z-accent)_35%,transparent)]' : 'text-muted hover:bg-border hover:text-fg'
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
              <span
                className={`block h-full rounded-full transition-[width] duration-300 ${ratio >= 0.8 ? 'bg-amber-400' : 'bg-accent/70'}`}
                style={{ width: `${Math.min(100, Math.max(2, ratio * 100))}%` }}
              />
            </span>
          </span>
        )}
        {props.busy ? (
          <button type="button" onClick={props.onStop} aria-label="Stop (Esc)" className="z-press flex h-9 w-9 items-center justify-center rounded-full bg-fg text-bg">
            <Square size={12} fill="currentColor" />
          </button>
        ) : (
          <button
            type="button"
            onClick={submit}
            disabled={!canSend}
            aria-label="Send"
            className="z-press flex h-9 w-9 items-center justify-center rounded-full bg-accent text-[#0A0A0B] shadow-[0_0_20px_-4px_var(--z-accent)] transition-all duration-200 disabled:bg-border disabled:text-muted disabled:shadow-none"
          >
            <ArrowUp size={18} strokeWidth={2.5} />
          </button>
        )}
      </div>
    </div>
  );
}
