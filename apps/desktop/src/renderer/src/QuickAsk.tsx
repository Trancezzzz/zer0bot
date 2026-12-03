import { useEffect, useLayoutEffect, useRef, useState } from 'react';
import { ArrowUp, CornerDownLeft, Maximize2, Plus, Square } from 'lucide-react';
import type { BotSummary } from '@zer0bot/core';
import { api, useBots, useConversation, useEvent, useModels } from './api';
import { AttachmentTray, filesFrom, MessageAttachments, useAttachments } from './Attachments';
import { cleanError } from './ChatPane';
import { Markdown } from './Markdown';
import { Ring } from './Ring';

/** Quick Ask uses the bot you last chatted with in the main window, else a pinned bot, else the first. */
const quickBot = (bots: BotSummary[]) => bots.find((b) => b.id === localStorage.getItem('zer0bot.lastBot')) ?? bots.find((b) => b.pinned) ?? bots[0];

/** Spotlight-style floating prompt opened by the global hotkey, tray, clipboard or screenshot. */
export function QuickAsk() {
  const [bots] = useBots();
  const [models, reloadModels] = useModels();
  const [conversationId, setConversationId] = useState<string | null>(null);
  const { messages, live, reload } = useConversation(conversationId);
  const [text, setText] = useState('');
  const [error, setError] = useState<string | null>(null);
  const [sending, setSending] = useState(false);
  const attachments = useAttachments();
  const panel = useRef<HTMLDivElement>(null);
  const input = useRef<HTMLTextAreaElement>(null);
  const bot = quickBot(bots);
  const busy = sending || live !== null || (bot?.streaming ?? false);
  const hasModel = models.some((g) => g.models.length);
  // Same choice as the main window: the bot's default if connected, else the first available model.
  const refs = models.flatMap((g) => g.models.map((m) => `${g.providerId}/${m.id}`));
  const modelRef = bot?.defaultModel && refs.includes(bot.defaultModel) ? bot.defaultModel : refs[0];

  useEffect(() => {
    document.documentElement.classList.add('quick-window');
  }, []);

  // Keep the native window exactly as tall as the panel.
  useLayoutEffect(() => {
    const el = panel.current;
    if (!el) return;
    const ro = new ResizeObserver(() => void api.invoke('quick:resize', { height: Math.min(900, Math.ceil(el.getBoundingClientRect().height) + 24) }));
    ro.observe(el);
    return () => ro.disconnect();
  }, []);

  useLayoutEffect(() => {
    const el = input.current;
    if (!el) return;
    el.style.height = 'auto';
    el.style.height = `${Math.min(el.scrollHeight, 160)}px`;
  }, [text]);

  useEvent('quick:shown', () => {
    reloadModels();
    requestAnimationFrame(() => input.current?.focus());
  });
  useEvent('quick:prefill', (p) => {
    reset();
    if (p.text) setText(p.text);
    if (p.image) attachments.addImage(p.image);
    requestAnimationFrame(() => input.current?.focus());
  });

  function reset() {
    setConversationId(null);
    setText('');
    setError(null);
    attachments.clear();
  }

  // Enter pressed right after the hotkey, before bots and models have loaded: send once they have.
  const waiting = useRef(false);
  useEffect(() => {
    if (waiting.current && bot && hasModel) {
      waiting.current = false;
      void send();
    }
  });

  async function send() {
    if ((!bot || !hasModel) && text.trim()) waiting.current = true;
    if (!bot || !hasModel || busy || attachments.busy || (!text.trim() && !attachments.items.length)) return;
    setError(null);
    setSending(true);
    try {
      const id = conversationId ?? (await api.invoke('bots:open', { id: bot.id, fresh: true })).conversationId;
      setConversationId(id);
      await api.invoke('chat:send', {
        conversationId: id,
        text: text.trim() || undefined,
        model: modelRef,
        ...(attachments.items.length && { attachments: attachments.payload() }),
      });
      setText('');
      attachments.clear();
      await reload();
    } catch (err) {
      setError(cleanError(err));
    } finally {
      setSending(false);
    }
  }

  const lastUser = [...messages].reverse().find((m) => m.role === 'user');
  const lastReply = messages.at(-1)?.role === 'assistant' ? messages.at(-1) : undefined;
  const answer = live?.text ?? lastReply?.content.map((p) => (p.type === 'text' ? p.text : '')).join('') ?? '';
  const errorNote = lastReply?.content.find((p) => p.type === 'error');

  return (
    <div className="flex h-full items-start justify-center p-3">
      <div
        ref={panel}
        className="z-pop-in w-full overflow-hidden rounded-[22px] border border-border/80 bg-surface/90 shadow-[0_24px_60px_-20px_rgb(0_0_0/0.7)] backdrop-blur-2xl"
        onDragOver={(e) => e.preventDefault()}
        onDrop={(e) => {
          e.preventDefault();
          void attachments.add(filesFrom(e.dataTransfer));
        }}
        onKeyDown={(e) => {
          if (e.key === 'Escape') {
            e.preventDefault();
            if (busy && conversationId) void api.invoke('chat:stop', { streamId: conversationId });
            else void api.invoke('quick:hide');
          }
        }}
      >
        <AttachmentTray a={attachments} />
        <div className="drag flex items-center gap-3 px-4 py-3">
          <span className="no-drag">
            <Ring size={22} variant={busy ? 'orbit' : 'static'} label={busy ? 'Working' : undefined} />
          </span>
          <label htmlFor="quick-input" className="sr-only">
            Ask zer0bot
          </label>
          <textarea
            id="quick-input"
            ref={input}
            rows={1}
            autoFocus
            value={text}
            disabled={!hasModel}
            onChange={(e) => setText(e.target.value)}
            onPaste={(e) => {
              const files = filesFrom(e.clipboardData);
              if (files.length) {
                e.preventDefault();
                void attachments.add(files);
              }
            }}
            onKeyDown={(e) => {
              if (e.key === 'Enter' && !e.shiftKey && !e.nativeEvent.isComposing) {
                e.preventDefault();
                void send();
              }
            }}
            placeholder={!bot ? 'Create a bot in zer0bot first' : hasModel ? (conversationId ? 'Ask a follow-up…' : 'Ask zer0bot anything…') : 'Connect a model in zer0bot first'}
            className="no-drag max-h-40 flex-1 resize-none bg-transparent text-[1.0625rem] leading-snug outline-none placeholder:text-muted"
          />
          {busy ? (
            <button type="button" onClick={() => conversationId && void api.invoke('chat:stop', { streamId: conversationId })} aria-label="Stop" className="no-drag z-press flex h-8 w-8 items-center justify-center rounded-full bg-fg text-bg">
              <Square size={11} fill="currentColor" />
            </button>
          ) : (
            <button
              type="button"
              onClick={() => void send()}
              disabled={!text.trim() && !attachments.items.length}
              aria-label="Send"
              className="no-drag z-press flex h-8 w-8 items-center justify-center rounded-full bg-accent text-on-accent disabled:bg-border disabled:text-muted"
            >
              <ArrowUp size={16} strokeWidth={2.5} />
            </button>
          )}
        </div>

        {(conversationId || error) && (
          <div className="z-fade-in border-t border-border/60">
            <div className="z-scroll max-h-[440px] overflow-y-auto px-5 py-4" aria-live="polite">
              {lastUser && <MessageAttachments parts={lastUser.content.filter((p) => p.type === 'image_ref' || p.type === 'file')} />}
              {error && <p role="alert" className="text-sm text-red-400">{error}</p>}
              {errorNote?.type === 'error' && <p role="alert" className="text-sm text-red-400">{errorNote.message}</p>}
              {answer ? (
                <div className={`markdown text-[0.9375rem] leading-relaxed ${live ? 'z-streaming' : ''}`}>
                  <Markdown text={answer} streaming={live !== null} />
                </div>
              ) : (
                busy && (
                  <span className="flex items-center gap-1 py-1" role="status" aria-label="Thinking">
                    <span className="z-dot" />
                    <span className="z-dot" style={{ animationDelay: '150ms' }} />
                    <span className="z-dot" style={{ animationDelay: '300ms' }} />
                  </span>
                )
              )}
            </div>
            <div className="flex items-center gap-1 border-t border-border/60 px-3 py-2 text-xs text-muted">
              <span className="flex items-center gap-1 px-1">
                <CornerDownLeft size={12} aria-hidden="true" /> to send · Esc to close
              </span>
              <span className="flex-1" />
              <button type="button" onClick={reset} className="flex items-center gap-1 rounded-full px-2.5 py-1 hover:bg-surface-2 hover:text-fg">
                <Plus size={12} aria-hidden="true" /> New
              </button>
              {conversationId && (
                <button
                  type="button"
                  onClick={() => void api.invoke('quick:openInMain', { conversationId })}
                  className="flex items-center gap-1 rounded-full px-2.5 py-1 hover:bg-surface-2 hover:text-fg"
                >
                  <Maximize2 size={12} aria-hidden="true" /> Open in full window
                </button>
              )}
            </div>
          </div>
        )}
      </div>
    </div>
  );
}
