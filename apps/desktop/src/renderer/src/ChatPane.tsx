import { useEffect, useLayoutEffect, useRef, useState } from 'react';
import {
  Brain, Check, ChevronLeft, ChevronRight, Columns2, NotebookPen, PanelRight, Copy, Download, EyeOff, Globe, SlidersHorizontal, House, Info, PanelLeft, Pencil, RefreshCw, SquarePen, ThumbsDown, ThumbsUp, TriangleAlert, Upload, X,
} from 'lucide-react';
import { promptVariables, type BotSummary, type ChatSettings, type ModelGroup, type SavedPrompt, type StoredMessage, type StoredPart } from '@zer0bot/core';
import { api, useConversation, useEvent, type LiveReply } from './api';
import { filesFrom, MessageAttachments, useAttachments } from './Attachments';
import { CanvasContext, CanvasPanel, createCanvasDoc } from './Canvas';
import { CompareBar, CompareView, type CompareRun } from './Compare';
import { Composer } from './Composer';
import { PromptFill } from './PromptLibrary';
import { ApprovalCard, Sources, stripToolBlocks, ToolCallCard, useApprovals } from './Tools';
import { BotAvatar } from './BotAvatar';
import { Markdown } from './Markdown';
import { ModelPicker } from './ModelPicker';
import { Ring, Skeleton } from './Ring';
import { ReadAloudButton, useTalkMode } from './Voice';
import { ComputerButton, ComputerPanel } from './Sandbox';
import { t } from './i18n';
import { ChatSettingsDialog } from './ChatSettingsDialog';

const IMG_EXT: Record<string, string> = { 'image/png': 'png', 'image/jpeg': 'jpg', 'image/webp': 'webp', 'image/gif': 'gif' };
const attachmentSrc = (p: { attachmentId: string; mimeType: string }) => `zfile://${p.attachmentId}.${IMG_EXT[p.mimeType] ?? 'png'}`;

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
  modelsLoaded: boolean;
  sidebarOpen: boolean;
  modelPickerSignal: number;
  prefill: { text: string; n: number } | null;
  bots: BotSummary[];
  prompts: SavedPrompt[];
  compareSignal: number;
  canvasSignal: number;
  onSelectBot: (id: string) => void;
  onToggleSidebar: () => void;
  onEditBot: () => void;
  onNewChat: () => void;
  onOpenSettings: () => void;
}) {
  const { bot, conversationId, models } = props;
  const { messages, live, liveById, info, reload, loading } = useConversation(conversationId);
  const [error, setError] = useState<string | null>(null);
  const [imaging, setImaging] = useState<string | null>(null);
  const [computerOpen, setComputerOpen] = useState(false);
  const [model, setModel] = useState('');
  const [think, setThink] = useState(false);
  const [research, setResearch] = useState(false);
  /** An image the next /image message changes instead of starting over. */
  const [editImage, setEditImage] = useState<{ attachmentId: string; name: string } | null>(null);
  const [editingId, setEditingId] = useState<string | null>(null);
  const [dragging, setDragging] = useState(false);
  const attachments = useAttachments();
  const scroller = useRef<HTMLDivElement>(null);
  const [compareOn, setCompareOn] = useState(false);
  const [compareSel, setCompareSel] = useState<string[]>([]);
  const [blind, setBlind] = useState(false);
  const [compareRun, setCompareRun] = useState<CompareRun | null>(null);
  const [filling, setFilling] = useState<SavedPrompt | null>(null);
  const [prefill, setPrefill] = useState(props.prefill);
  const [seenCompareSignal, setSeenCompareSignal] = useState(props.compareSignal);
  const [pickerSignal, setPickerSignal] = useState(0);
  const [canvasDoc, setCanvasDoc] = useState<string | null>(null);
  const [seenCanvasSignal, setSeenCanvasSignal] = useState(props.canvasSignal);
  if (props.canvasSignal !== seenCanvasSignal) {
    setSeenCanvasSignal(props.canvasSignal);
    if (canvasDoc) setCanvasDoc(null);
    else if (conversationId) {
      // Reopen the latest document, or start a blank one.
      void api.invoke('canvas:list', { conversationId }).then(async (docs) => setCanvasDoc(docs[0]?.id ?? (await createCanvasDoc(conversationId, '', 'markdown'))));
    }
  }
  const openInCanvas = (content: string, lang: string) => {
    if (conversationId) void createCanvasDoc(conversationId, content, lang).then(setCanvasDoc);
  };

  /** Canvas "edit selection": asks through this chat and returns the code block from the reply. */
  async function askCanvasEdit(selection: string, instruction: string, doc: { title: string; lang: string }) {
    if (!conversationId) throw new Error('No chat open');
    const fence = '```';
    const finished = new Set<string>();
    const off = api.on('chat:chunks', (p) => p.done && p.messageId && finished.add(p.messageId));
    try {
      const res = await api.invoke('chat:send', {
        conversationId,
        model: activeRef || undefined,
        text: [
          `Edit this part of my ${doc.lang} canvas "${doc.title}".`,
          `Instruction: ${instruction}`,
          'Reply with ONLY the replacement in one code block. No explanation.',
          '',
          `${fence}${doc.lang}`,
          selection,
          fence,
        ].join('\n'),
      });
      const id = res.assistantMessageId;
      await new Promise<void>((resolve, reject) => {
        const timer = setTimeout(() => reject(new Error('The edit took too long.')), 5 * 60_000);
        const check = () => (finished.has(id) ? (clearTimeout(timer), resolve()) : setTimeout(check, 100));
        check();
      });
      const [m] = await api.invoke('conversations:messagesById', { conversationId, ids: [id] });
      const err = m?.content.find((p) => p.type === 'error');
      if (err && 'message' in err) throw new Error(err.message);
      const text = m ? textOf(m.content) : '';
      const block = /```[\w+-]*\n([\s\S]*?)```/.exec(text);
      return (block ? block[1]! : text).replace(/\n$/, '');
    } finally {
      off();
      await reload();
    }
  }
  const [memoryEnabled, setMemoryEnabled] = useState(false);
  const [memoryOn, setMemoryOn] = useState(true);
  const [chatSettingsOpen, setChatSettingsOpen] = useState(false);
  // Each chat remembers its model and toggles; a new chat starts from the bot's defaults.
  const [settingsFor, setSettingsFor] = useState<string | undefined>();
  if (info?.id !== settingsFor) {
    setSettingsFor(info?.id);
    setModel(info?.settings.model ?? '');
    setThink(info?.settings.think ?? bot.think);
    setResearch(info?.settings.research ?? false);
    setMemoryOn(info?.settings.memory ?? true);
  }
  const saveChat = (settings: ChatSettings) => void (conversationId && api.invoke('conversations:setSettings', { conversationId, settings }));
  const chooseModel = (ref: string) => {
    setModel(ref);
    saveChat({ model: ref });
  };
  const [proposal, setProposal] = useState<string | null>(null);
  useEffect(() => {
    void api.invoke('settings:get', { key: 'memoryEnabled' }).then((v) => setMemoryEnabled(v === true));
  }, []);
  useEvent('memory:changed', () => void api.invoke('settings:get', { key: 'memoryEnabled' }).then((v) => setMemoryEnabled(v === true)));
  useEvent('memory:proposal', (p) => p.conversationId === conversationId && setProposal(p.content));
  const approvals = useApprovals(conversationId);
  if (props.compareSignal !== seenCompareSignal) {
    setSeenCompareSignal(props.compareSignal);
    setCompareOn((on) => !on);
  }
  if (props.prefill && props.prefill.n !== prefill?.n && (prefill?.n ?? 0) < props.prefill.n) setPrefill(props.prefill);
  const insert = (text: string) => setPrefill((p) => ({ text, n: Math.max(p?.n ?? 0, props.prefill?.n ?? 0) + 1 }));
  const modelName = (ref: string) => {
    const [pid, ...rest] = ref.split('/');
    return models.find((g) => g.providerId === pid)?.models.find((m) => m.id === rest.join('/'))?.displayName ?? ref;
  };

  const available = models.flatMap((g) => g.models.map((m) => ({ ref: `${g.providerId}/${m.id}`, m })));
  // Project default, then the bot's, then the first connected model.
  const preferred = [info?.project?.defaultModel, bot.defaultModel].find((r) => r && available.some((a) => a.ref === r));
  const fallbackRef = preferred ?? available[0]?.ref ?? '';
  const activeRef = available.some((a) => a.ref === model) ? model : fallbackRef;
  const active = available.find((a) => a.ref === activeRef)?.m;
  const busy = bot.streaming || live !== null;

  useLayoutEffect(() => {
    const el = scroller.current;
    // "Follow replies" off: stay where the reader is.
    if (el && document.documentElement.dataset['follow'] !== 'off' && el.scrollHeight - el.scrollTop - el.clientHeight < 240) el.scrollTop = el.scrollHeight;
  });

  async function send(input: { text?: string; parentId?: string | null; replyTo?: string; asBot?: string }, withAttachments = false) {
    if (!conversationId) return;
    setError(null);
    const img = /^\/image\s+([\s\S]+)/.exec(input.text ?? '');
    if (img && !input.asBot && !input.parentId) {
      setImaging(img[1]!.trim());
      try {
        await api.invoke('images:generate', { conversationId, prompt: img[1]!.trim(), ...(editImage && { editOf: editImage.attachmentId }) });
        setEditImage(null);
        await reload();
      } catch (err) {
        setError(cleanError(err));
      } finally {
        setImaging(null);
      }
      return;
    }
    if (compareOn && withAttachments && !input.asBot) {
      if (compareSel.length < 2) return setError('Pick at least two models to compare.');
      try {
        const res = await api.invoke('chat:compare', {
          conversationId,
          text: input.text,
          models: compareSel,
          reasoning: think || undefined,
          ...(attachments.items.length && { attachments: attachments.payload() }),
        });
        attachments.clear();
        setCompareRun({ conversationId, userMessageId: res.userMessageId, prompt: input.text ?? 'Attachment', blind, replies: res.replies });
        await reload();
      } catch (err) {
        setError(cleanError(err));
      }
      return;
    }
    try {
      await api.invoke('chat:send', {
        conversationId,
        ...input,
        model: activeRef || undefined,
        reasoning: think || undefined,
        research: research || undefined,
        memory: memoryEnabled ? memoryOn : undefined,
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

  function exportChat() {
    const md = [
      `# ${info?.title ?? bot.name}`,
      '',
      ...messages.flatMap((m) => {
        const who = m.role === 'user' ? 'You' : `${bot.name}${m.modelId ? ` (${m.modelId})` : ''}`;
        const files = m.content.flatMap((p) => (p.type === 'file' || p.type === 'image_ref' ? [`> Attached: ${p.name}`] : []));
        return [`**${who}:**`, '', ...files, textOf(m.content), ''];
      }),
    ].join('\n');
    const name = (info?.title ?? bot.name).replace(/[^\w\- ]+/g, '').trim().slice(0, 60) || 'chat';
    if (conversationId) void api.invoke('data:exportChat', { conversationId, markdown: md });
    else void api.invoke('files:saveText', { defaultName: `${name}.md`, content: md });
  }

  // Stopping by conversation id also works for replies started before this pane mounted.
  const stop = () => conversationId && void api.invoke('chat:stop', { streamId: conversationId });

  const turns = agentTurns(messages);
  const emptyChat = !compareRun && !loading && messages.length === 0 && !live;
  const lastReply = textOf([...messages].reverse().find((m) => m.role === 'assistant')?.content ?? []);
  const talk = useTalkMode({ busy, lastReply, send: (text) => void send({ text }), onError: setError });
  const used = estimateTokens(bot.systemPrompt) + messages.reduce((n, m) => n + partsTokens(m.content), 0) + estimateTokens(live?.text ?? '');

  return (
    <CanvasContext.Provider value={conversationId ? openInCanvas : null}>
    <div className="flex min-w-0 flex-1">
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
        className={`drag absolute inset-x-0 top-0 z-10 flex h-12 items-center gap-1 border-b border-border/50 bg-surface/70 px-3 backdrop-blur-xl ${!isMac && !canvasDoc && !(computerOpen && bot.sandbox.enabled) ? 'pr-[150px]' : ''} ${!props.sidebarOpen && isMac ? 'pl-20' : ''}`}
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
          // Narrow chat column (Canvas open): the chip flows left instead of centring over the icons.
          className={`no-drag flex items-center gap-2 rounded-full border border-border/60 bg-surface-2/80 py-1 pl-1 pr-3 text-sm font-semibold shadow-sm transition-all duration-200 hover:border-border hover:bg-surface-2 ${
            canvasDoc || computerOpen ? 'min-w-0 truncate' : 'absolute left-1/2 -translate-x-1/2'
          }`}
        >
          <BotAvatar bot={bot} size={22} pulse={busy} />
          {bot.name}
          {info?.isPrivate && (
            <span title="Private chat: not saved, synced or remembered. It’s deleted when zer0bot restarts or quits." className="flex items-center gap-1 rounded-full bg-fg/10 px-1.5 py-0.5 text-[0.625rem] font-medium">
              <EyeOff size={10} aria-hidden="true" /> Private
            </span>
          )}
          {info?.localOnly && messages.length > 0 && (
            <span title="Local only: this chat never left your computer" className="flex items-center gap-1 rounded-full bg-accent/10 px-1.5 py-0.5 text-[0.625rem] font-medium text-accent">
              <House size={10} aria-hidden="true" /> Local
            </span>
          )}
        </button>
        <span className="flex-1" />
        {bot.sandbox.enabled && (
          <ComputerButton
            botId={bot.id}
            open={computerOpen}
            onToggle={() => {
              setComputerOpen((o) => !o);
              setCanvasDoc(null);
            }}
            // Like watching a colleague's screen: open the panel when the bot starts working, if there's room.
            onBotStarted={() => {
              if (window.innerWidth >= 1100 && !canvasDoc) setComputerOpen(true);
            }}
          />
        )}
        <HeaderButton label={compareOn ? 'Leave compare mode (Ctrl+Shift+C)' : 'Compare models (Ctrl+Shift+C)'} onClick={() => setCompareOn((on) => !on)} pressed={compareOn}>
          <Columns2 size={16} />
        </HeaderButton>
        <HeaderButton label="Chat settings" onClick={() => setChatSettingsOpen(true)} pressed={!!info?.instructions || Object.keys(info?.settings ?? {}).some((k) => ['temperature', 'maxTokens', 'contextMessages'].includes(k) && info?.settings[k as keyof ChatSettings] != null)}>
          <SlidersHorizontal size={16} />
        </HeaderButton>
        <HeaderButton label="New chat (Ctrl+N)" onClick={props.onNewChat}>
          <SquarePen size={16} />
        </HeaderButton>
      </header>

      {/* A new chat centres its greeting and composer (spacers above and below); a thread fills the pane. */}
      {emptyChat && <div className="flex-1" aria-hidden="true" />}
      <div ref={scroller} className={`z-scroll relative min-h-0 overflow-y-auto pt-12 ${emptyChat ? 'flex-none' : 'flex-1'}`} aria-busy={busy}>
        {compareRun ? (
          <CompareView
            run={compareRun}
            liveById={liveById}
            modelName={modelName}
            onClose={() => setCompareRun(null)}
            onContinue={(id) => {
              setCompareRun(null);
              setCompareOn(false);
              void switchTo(id);
            }}
          />
        ) : loading ? (
          <ThreadSkeleton />
        ) : messages.length === 0 && !live ? (
          <EmptyState bot={bot} onPick={(text) => void send({ text })} onEdit={props.onEditBot} disabled={!active} />
        ) : (
          <ol className="mx-auto flex max-w-[var(--z-chat-w,48rem)] flex-col gap-4 px-6 py-8" aria-live="polite">
            {messages.map((m, i) => {
              if (m.role === 'tool') return null; // shown inside the tool cards of the reply that asked for it
              const prev = messages[i - 1];
              const isLive = live !== null && i === messages.length - 1 && m.role === 'assistant';
              return (
                <li key={m.id} className="z-msg-in flex flex-col gap-3">
                  {(!prev || m.createdAt - prev.createdAt > GAP_MS) && (
                    <time className="self-center rounded-full bg-surface-2/60 px-3 py-1 text-[0.6875rem] font-medium text-muted">{stamp(m.createdAt)}</time>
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
                      botId={bot.id}
                      live={isLive ? live : null}
                      disabled={busy}
                      results={turns.results.get(m.id) ?? []}
                      steps={turns.steps}
                      citations={turns.citations.get(m.id) ?? []}
                      onRegenerate={() => m.parentId && void send({ replyTo: m.parentId })}
                      onOpenCanvas={(text) => openInCanvas(text, 'markdown')}
                      onEditImage={(p) => {
                        setEditImage(p);
                        insert('/image ');
                      }}
                      onSwitch={(id) => void switchTo(id)}
                    />
                  )}
                </li>
              );
            })}
            {imaging && (
              <li className="flex flex-col">
                <div role="status" className="z-assistant-bubble flex items-center gap-2 self-start rounded-3xl rounded-bl-lg px-4 py-3 text-sm text-muted">
                  <Ring size={18} variant="orbit" label="Generating image" />
                  <span className="z-shimmer">Generating image…</span>
                </div>
              </li>
            )}
            {proposal && (
              <li className="flex flex-col">
                <div role="alertdialog" aria-label="Save to memory?" className="z-pop-in flex max-w-[85%] items-center gap-2 self-start rounded-2xl border border-accent/40 bg-accent/5 px-3 py-2 text-sm">
                  <NotebookPen size={15} className="shrink-0 text-accent" aria-hidden="true" />
                  <span className="min-w-0 flex-1">
                    Save to memory: <strong>{proposal}</strong>?
                  </span>
                  <button type="button" onClick={() => void api.invoke('memory:add', { content: proposal }).then(() => setProposal(null))} className="z-press rounded-full bg-fg px-3 py-1 text-xs font-semibold text-bg">
                    Save
                  </button>
                  <button type="button" onClick={() => setProposal(null)} className="rounded-full px-2 py-1 text-xs text-muted hover:text-fg">
                    Not now
                  </button>
                </div>
              </li>
            )}
            {approvals.map((a) => (
              <li key={a.requestId} className="flex flex-col">
                <ApprovalCard a={a} />
              </li>
            ))}
          </ol>
        )}
      </div>

      <div className={`relative mx-auto w-full max-w-[var(--z-chat-w,48rem)] px-6 pt-2 ${emptyChat ? 'pb-2' : 'pb-5'}`}>
        {error && (
          <p role="alert" className="z-pop-in mb-2 flex items-start gap-2 rounded-xl border border-red-500/30 bg-red-500/10 px-3 py-2 text-sm text-red-300">
            <TriangleAlert size={15} className="mt-0.5 shrink-0" aria-hidden="true" />
            <span className="flex-1">{error}</span>
            <button type="button" onClick={() => setError(null)} aria-label="Dismiss error">
              <X size={14} />
            </button>
          </p>
        )}
        {!props.modelsLoaded ? (
          <Skeleton className="h-[6.5rem] w-full rounded-[26px]" />
        ) : available.length === 0 ? (
          <div className="z-pop-in flex items-center justify-between gap-3 rounded-2xl border border-border bg-surface-2 px-4 py-3 text-sm">
            <span className="text-muted">No model connected yet. Add an API key, start a local server, or download a model.</span>
            <button type="button" onClick={props.onOpenSettings} className="z-press shrink-0 rounded-full bg-accent px-3.5 py-1.5 text-xs font-semibold text-on-accent">
              Connect a model
            </button>
          </div>
        ) : (
          <>
          {editImage && (
            <p role="status" className="mx-auto mb-2 flex w-fit items-center gap-2 rounded-full border border-border bg-surface-2 px-3 py-1 text-xs">
              <Pencil size={12} className="text-accent" aria-hidden="true" /> Editing “{editImage.name}”: type <code>/image</code> and the change you want
              <button type="button" onClick={() => setEditImage(null)} aria-label="Stop editing this image" className="flex min-h-[24px] min-w-[24px] items-center justify-center rounded-full text-muted hover:text-fg">
                <X size={12} />
              </button>
            </p>
          )}
          {compareOn && <CompareBar models={models} selected={compareSel} onChange={setCompareSel} blind={blind} onBlind={setBlind} onClose={() => setCompareOn(false)} />}
          <Composer
            draftKey={!conversationId ? null : info?.id !== conversationId ? undefined : info.isPrivate ? null : conversationId}
            placeholder={t('composer.placeholder', { bot: bot.name })}
            busy={busy}
            attachments={attachments}
            prefill={prefill}
            bots={props.bots}
            prompts={props.prompts}
            compareCount={compareOn ? compareSel.length : 0}
            actions={{
              openModelPicker: () => setPickerSignal((n) => n + 1),
              toggleCompare: () => setCompareOn((on) => !on),
              newChat: props.onNewChat,
              exportChat,
              usePrompt: (p) => (promptVariables(p.body).length ? setFilling(p) : insert(p.body)),
              switchBot: props.onSelectBot,
              toggleThink: () => {
                setThink(!think);
                saveChat({ think: !think });
              },
              toggleResearch: () => {
                setResearch(!research);
                saveChat({ research: !research });
              },
            }}
            onSend={(text, opts) => void send({ text: text || undefined, asBot: opts.asBot }, true)}
            onStop={stop}
            picker={<ModelPicker models={models} value={activeRef} onChange={chooseModel} openSignal={props.modelPickerSignal + pickerSignal} />}
            canThink={active?.reasoning ?? false}
            research={research}
            vision={{
              ok: active?.vision ?? true,
              model: active?.displayName ?? 'This model',
              // Same provider first (keeps the chat local or on the same bill), then anything with vision.
              switchTo: ((v) => (v ? { name: v.m.displayName, apply: () => chooseModel(v.ref) } : null))(
                available.find((x) => x.m.vision && x.ref.split('/')[0] === activeRef.split('/')[0]) ?? available.find((x) => x.m.vision),
              ),
            }}
            talk={talk}
            think={think}
            memoryOn={memoryEnabled ? memoryOn : null}
            onToggleMemory={() => {
              setMemoryOn(!memoryOn);
              saveChat({ memory: !memoryOn });
            }}
            onError={setError}
            onEditLast={() => {
              const lastUser = [...messages].reverse().find((m) => m.role === 'user');
              if (lastUser && !busy) setEditingId(lastUser.id);
            }}
            used={used}
            contextWindow={active?.contextWindow}
          />
          </>
        )}
      </div>
      {emptyChat && <div className="flex-[1.4]" aria-hidden="true" />}

      {filling && (
        <PromptFill
          prompt={filling}
          onClose={() => setFilling(null)}
          onUse={(text) => {
            setFilling(null);
            insert(text);
          }}
        />
      )}

      {dragging && (
        <div className="z-fade-in pointer-events-none absolute inset-3 z-30 flex flex-col items-center justify-center gap-3 rounded-3xl border-2 border-dashed border-accent/60 bg-surface/80 backdrop-blur-md">
          <Upload size={28} className="text-accent" aria-hidden="true" />
          <p className="text-sm font-medium">Drop to attach</p>
          <p className="text-xs text-muted">Images, PDFs, Word documents, text and code</p>
        </div>
      )}
    </section>
    {computerOpen && !canvasDoc && bot.sandbox.enabled && (
      <div className="w-[min(42%,620px)] shrink-0">
        <ComputerPanel botId={bot.id} botName={bot.name} onClose={() => setComputerOpen(false)} />
      </div>
    )}
    {chatSettingsOpen && info && <ChatSettingsDialog chat={info} bot={bot} onClose={() => setChatSettingsOpen(false)} />}
    {canvasDoc && conversationId && (
      <div className="w-[min(46%,720px)] shrink-0">
        <CanvasPanel sandboxBotId={bot.sandbox.enabled ? bot.id : null} conversationId={conversationId} docId={canvasDoc} onSelectDoc={setCanvasDoc} onClose={() => setCanvasDoc(null)} onAskEdit={askCanvasEdit} />
      </div>
    )}
    </div>
    </CanvasContext.Provider>
  );
}

function HeaderButton({ label, onClick, children, pressed }: { label: string; onClick: () => void; children: React.ReactNode; pressed?: boolean }) {
  return (
    <button
      type="button"
      onClick={onClick}
      aria-label={label}
      aria-pressed={pressed}
      title={label}
      className={`no-drag inline-flex h-8 w-8 items-center justify-center rounded-full transition-colors duration-150 hover:bg-surface-2 hover:text-fg ${pressed ? 'bg-accent/15 text-accent' : 'text-muted'}`}
    >
      {children}
    </button>
  );
}

function EmptyState({ bot, onPick, onEdit, disabled }: { bot: BotSummary; onPick: (s: string) => void; onEdit: () => void; disabled: boolean }) {
  return (
    <div className="flex h-full flex-col items-center justify-center gap-7 px-6 py-10">
      <div className={bot.avatar === null ? undefined : 'z-breathe'}>{bot.avatar === null ? <Ring size={72} variant="draw" /> : <BotAvatar bot={bot} size={72} />}</div>
      <div className="z-fade-up flex flex-col items-center gap-2 text-center">
        <h1 className="text-[1.75rem] font-semibold tracking-tight">{t('empty.title')}</h1>
        <p className="max-w-md text-sm text-muted">{t(bot.starters.length ? 'empty.withStarters' : 'empty.noStarters', { bot: bot.name })}</p>
      </div>
      <ul className="grid w-full max-w-xl grid-cols-1 gap-2.5 sm:grid-cols-2" aria-label={t('empty.suggestions')}>
        {bot.starters.map((s, i) => (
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
      {!bot.starters.length && (
        <button type="button" onClick={onEdit} className="text-xs text-muted underline-offset-4 hover:text-fg hover:underline">
          {t('empty.addStarters')}
        </button>
      )}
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
    <span className="flex items-center gap-0.5 text-[0.6875rem] tabular-nums text-muted" role="group" aria-label="Versions">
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
          className="w-full resize-none bg-transparent px-1 text-[0.9375rem] outline-none"
        />
        <div className="flex justify-end gap-2">
          <button type="button" onClick={props.onCancel} className="rounded-full px-3 py-1.5 text-xs text-muted hover:text-fg">
            Cancel
          </button>
          <button type="submit" className="z-press rounded-full bg-accent px-3 py-1.5 text-xs font-semibold text-on-accent">
            Send
          </button>
        </div>
      </form>
    );
  }

  return (
    <div className="group flex max-w-[80%] flex-col items-end gap-1.5 self-end">
      <MessageAttachments parts={props.message.content} />
      {text && <div className="z-user-bubble whitespace-pre-wrap break-words rounded-3xl rounded-br-lg px-4 py-2.5 text-[0.9375rem]">{text}</div>}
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

/**
 * Agent bookkeeping for display: each assistant reply's tool results (from the 'tool' message
 * under it), a running step number per tool call, and the sources gathered during a turn,
 * attached to the turn's final answer.
 */
function agentTurns(messages: StoredMessage[]) {
  const results = new Map<string, Extract<StoredPart, { type: 'tool_result' }>[]>();
  const citations = new Map<string, { url: string; title?: string }[]>();
  const steps = new Map<string, number>();
  let gathered: { url: string; title?: string }[] = [];
  let step = 0;
  for (const m of messages) {
    const cites = m.content.flatMap((p) => (p.type === 'citation' ? [{ url: p.url, title: p.title }] : []));
    if (m.role === 'user') {
      gathered = [];
      step = 0;
    } else if (m.role === 'tool') {
      if (m.parentId) results.set(m.parentId, m.content.filter((p): p is Extract<StoredPart, { type: 'tool_result' }> => p.type === 'tool_result'));
      gathered.push(...cites);
    } else {
      gathered.push(...cites);
      for (const p of m.content) if (p.type === 'tool_call') steps.set(p.id, ++step);
      if (!m.content.some((p) => p.type === 'tool_call') && !/<tool_call>/.test(textOf(m.content))) {
        citations.set(m.id, gathered);
        gathered = [];
      }
    }
  }
  return { results, citations, steps };
}

/** Tool calls in a reply: native tool_call parts, or <tool_call> blocks from text-based tool calling. */
function callsOf(parts: StoredPart[]) {
  const native = parts.flatMap((p) => (p.type === 'tool_call' ? [{ id: p.id, name: p.name, arguments: p.arguments }] : []));
  if (native.length) return native;
  return [...textOf(parts).matchAll(/<tool_call>\s*([\s\S]*?)\s*<\/tool_call>/g)].flatMap((m, i) => {
    try {
      const j = JSON.parse(m[1]!) as { name?: string; arguments?: unknown };
      return j.name ? [{ id: `text-${i}`, name: j.name, arguments: JSON.stringify(j.arguments ?? {}) }] : [];
    } catch {
      return [];
    }
  });
}

function AssistantMessage(props: {
  message: StoredMessage;
  botId: string;
  live: LiveReply | null;
  disabled: boolean;
  results: Extract<StoredPart, { type: 'tool_result' }>[];
  steps: Map<string, number>;
  citations: { url: string; title?: string }[];
  onRegenerate: () => void;
  onOpenCanvas: (text: string) => void;
  onEditImage: (image: { attachmentId: string; name: string }) => void;
  onSwitch: (id: string) => void;
}) {
  const { message, live } = props;
  const parts: StoredPart[] = live
    ? [...(live.reasoning ? [{ type: 'reasoning' as const, text: live.reasoning }] : []), ...(live.text ? [{ type: 'text' as const, text: live.text }] : []), ...live.extra]
    : message.content;
  const text = stripToolBlocks(textOf(parts));
  const calls = props.live ? [] : callsOf(message.content);
  const reasoning = parts.map((p) => (p.type === 'reasoning' ? p.text : '')).join('');
  const notes = parts.filter((p): p is Extract<StoredPart, { type: 'notice' | 'error' }> => p.type === 'notice' || p.type === 'error');
  const pending = live !== null && !text && !reasoning && !calls.length;
  const u = message.usage;

  return (
    <div className="z-assistant-row group flex w-full max-w-[85%] flex-col items-start gap-1.5 self-start">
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
        <div className="z-assistant-bubble markdown max-w-full rounded-3xl rounded-bl-lg px-4 py-2.5 text-[0.9375rem] leading-relaxed">
          {pending ? (
            <span className="flex items-center gap-2 py-1 text-sm text-muted">
              <Ring size={18} variant="orbit" label="Thinking" />
              <span className="z-shimmer">Thinking…</span>
            </span>
          ) : (
            <div className={live !== null ? 'z-streaming' : undefined}>
              <Markdown text={text} streaming={live !== null} />
            </div>
          )}
        </div>
      )}
      {!live &&
        message.content.map((p) =>
          p.type === 'image_ref' ? (
            <figure key={p.attachmentId} className="group/img relative">
              <img src={attachmentSrc(p)} alt={p.name} className="max-h-96 max-w-full rounded-2xl border border-border bg-surface-2" />
              <button
                type="button"
                onClick={() => void api.invoke('files:saveImage', { attachmentId: p.attachmentId, mimeType: p.mimeType, name: p.name })}
                aria-label="Save image"
                title="Save image"
                className="absolute right-2 top-2 rounded-full bg-bg/80 p-1.5 text-fg opacity-0 backdrop-blur transition-opacity duration-150 focus-visible:opacity-100 group-hover/img:opacity-100"
              >
                <Download size={14} />
              </button>
              <button
                type="button"
                onClick={() => props.onEditImage({ attachmentId: p.attachmentId, name: p.name })}
                aria-label="Edit image"
                title="Edit this image: describe the change"
                className="absolute right-10 top-2 rounded-full bg-bg/80 p-1.5 text-fg opacity-0 backdrop-blur transition-opacity duration-150 focus-visible:opacity-100 group-hover/img:opacity-100"
              >
                <Pencil size={14} />
              </button>
            </figure>
          ) : null,
        )}
      {calls.map((c, i) => (
        <ToolCallCard key={c.id} botId={props.botId} call={c} step={props.steps.get(c.id)} result={props.results.find((r) => r.toolCallId === c.id) ?? (c.id.startsWith('text-') ? props.results[i] : undefined)} />
      ))}
      {live && props.citations.length > 0 && (
        <p role="status" className="flex items-center gap-1.5 px-2 text-xs text-muted">
          <Globe size={12} aria-hidden="true" /> Read {new Set(props.citations.map((c) => c.url)).size} source{new Set(props.citations.map((c) => c.url)).size === 1 ? '' : 's'} so far…
        </p>
      )}
      <Sources citations={props.citations} />
      {notes.map((n, i) => (
        <p key={i} role={n.type === 'error' ? 'alert' : undefined} className={`flex items-start gap-1.5 px-2 text-xs ${n.type === 'error' ? 'text-red-400' : 'text-muted'}`}>
          {n.type === 'error' ? <TriangleAlert size={13} className="mt-px shrink-0" aria-hidden="true" /> : <Info size={13} className="mt-px shrink-0" aria-hidden="true" />}
          {n.message}
        </p>
      ))}
      {!live && (
        <div className="flex items-center gap-1 px-1 text-[0.6875rem] text-muted">
          <BranchNav message={message} onSwitch={props.onSwitch} disabled={props.disabled} />
          <span className="flex items-center gap-1 opacity-0 transition-opacity duration-200 group-focus-within:opacity-100 group-hover:opacity-100">
            {text && <CopyButton text={text} />}
            {text && <ReadAloudButton text={text} className="rounded-md p-1 transition-colors duration-150 hover:bg-surface-2 hover:text-fg" />}
            <ActionButton label="Regenerate" onClick={props.onRegenerate} disabled={props.disabled}>
              <RefreshCw size={13} />
            </ActionButton>
            <Feedback key={message.id} message={message} />
            {text && (
              <ActionButton label="Open in Canvas" onClick={() => props.onOpenCanvas(text)}>
                <PanelRight size={13} />
              </ActionButton>
            )}
            {message.modelId && <span className="z-msg-details ml-1">{message.modelId}</span>}
            {u && (
              <span title={`${u.inputTokens} tokens in · ${u.outputTokens} tokens out`} className="z-msg-details tabular-nums">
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

/** Thumbs up/down on a reply, with an optional note after rating. Kept on this device only. */
function Feedback({ message }: { message: StoredMessage }) {
  const [rating, setRating] = useState(message.feedback?.rating ?? null);
  const [note, setNote] = useState(message.feedback?.note ?? '');
  const [asking, setAsking] = useState(false);
  const save = (r: 1 | -1 | null, n: string | null) => void api.invoke('messages:feedback', { messageId: message.id, rating: r, note: n });
  const rate = (r: 1 | -1) => {
    const next = rating === r ? null : r;
    setRating(next);
    setAsking(next !== null);
    if (next === null) setNote('');
    save(next, next === null ? null : note || null);
  };
  return (
    <>
      <button type="button" onClick={() => rate(1)} aria-pressed={rating === 1} aria-label="Good reply" title="Good reply" className={`rounded-md p-1 transition-colors duration-150 hover:bg-surface-2 hover:text-fg ${rating === 1 ? 'text-accent' : ''}`}>
        <ThumbsUp size={13} />
      </button>
      <button type="button" onClick={() => rate(-1)} aria-pressed={rating === -1} aria-label="Bad reply" title="Bad reply" className={`rounded-md p-1 transition-colors duration-150 hover:bg-surface-2 hover:text-fg ${rating === -1 ? 'text-accent' : ''}`}>
        <ThumbsDown size={13} />
      </button>
      {asking && (
        <input
          autoFocus
          value={note}
          maxLength={1000}
          onChange={(e) => setNote(e.target.value)}
          onKeyDown={(e) => {
            if (e.key === 'Enter') {
              save(rating, note.trim() || null);
              setAsking(false);
            } else if (e.key === 'Escape') setAsking(false);
          }}
          onBlur={() => {
            save(rating, note.trim() || null);
            setAsking(false);
          }}
          placeholder={rating === -1 ? 'What went wrong? (optional, Enter to save)' : 'What was good? (optional)'}
          aria-label="Note about this reply"
          className="ml-1 w-64 rounded-md border border-border bg-surface-2 px-2 py-0.5 text-xs text-fg outline-none focus:border-accent"
        />
      )}
    </>
  );
}

/** Placeholder thread while a conversation's messages load. */
function ThreadSkeleton() {
  return (
    <div className="mx-auto flex max-w-[var(--z-chat-w,48rem)] flex-col gap-5 px-6 py-8" role="status" aria-label="Loading messages" aria-busy="true">
      <Skeleton className="h-10 w-1/2 self-end rounded-3xl" />
      <div className="flex w-3/4 flex-col gap-2 rounded-3xl bg-surface-2/40 p-4">
        <Skeleton className="h-3 w-full" />
        <Skeleton className="h-3 w-11/12" />
        <Skeleton className="h-3 w-2/3" />
      </div>
      <Skeleton className="h-10 w-2/5 self-end rounded-3xl" />
      <div className="flex w-2/3 flex-col gap-2 rounded-3xl bg-surface-2/40 p-4">
        <Skeleton className="h-3 w-full" />
        <Skeleton className="h-3 w-4/5" />
      </div>
    </div>
  );
}
