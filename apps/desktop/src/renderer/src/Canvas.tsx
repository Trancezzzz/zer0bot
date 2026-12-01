import { createContext, useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { Check, Code2, Download, Eye, FileDiff, History, Loader2, Play, RotateCcw, Sparkles, X } from 'lucide-react';
import { canvasRunner, type CanvasDoc, type CanvasVersion } from '@zer0bot/core';
import { api } from './api';
import { diffLines } from './diff';
import { Markdown } from './Markdown';
import { Skeleton } from './Ring';

/** Lets code blocks and replies open their content in the Canvas. */
export const CanvasContext = createContext<((content: string, lang: string) => void) | null>(null);

const PREVIEWABLE = new Set(['html', 'htm', 'css', 'js', 'javascript', 'svg']);
const EXT: Record<string, string> = { markdown: 'md', md: 'md', html: 'html', htm: 'html', css: 'css', js: 'js', javascript: 'js', ts: 'ts', typescript: 'ts', tsx: 'tsx', jsx: 'jsx', python: 'py', py: 'py', json: 'json', svg: 'svg' };

/** Wraps a snippet into a standalone page for the sandboxed preview. */
export function previewDocument(lang: string, content: string): string {
  const l = lang.toLowerCase();
  if (l === 'html' || l === 'htm' || l === 'svg') return /<html[\s>]/i.test(content) || l === 'svg' ? content : `<!doctype html><meta charset="utf-8">${content}`;
  const base = '<!doctype html><meta charset="utf-8"><style>body{font:15px system-ui,sans-serif;margin:16px;color:#222}pre#out{white-space:pre-wrap;font:13px ui-monospace,monospace}</style>';
  if (l === 'css') {
    return `${base}<style>${content}</style><main><h1>Heading</h1><p>Paragraph with a <a href="#">link</a> and <strong>bold</strong> text.</p><button>Button</button><ul><li>One</li><li>Two</li></ul><div class="box card container">.box .card .container</div></main>`;
  }
  // JavaScript: show console output and errors on the page.
  return `${base}<pre id="out"></pre><script>(()=>{const o=document.getElementById('out');const w=(p,a)=>o.textContent+=(p?p+' ':'')+a.map(x=>{try{return typeof x==='string'?x:JSON.stringify(x)}catch{return String(x)}}).join(' ')+'\\n';console.log=(...a)=>w('',a);console.error=(...a)=>w('[error]',a);console.warn=(...a)=>w('[warn]',a);addEventListener('error',e=>w('[error]',[e.message]));})();</script><script>${content.replace(/<\/script/gi, '<\\/script')}</script>`;
}

const titleFor = (content: string, lang: string) =>
  /^#\s+(.+)$/m.exec(content)?.[1]?.slice(0, 80) ?? (lang === 'markdown' ? 'Document' : `${lang.toUpperCase()} snippet`);

/** Creates a Canvas document for a conversation and returns its id. */
export async function createCanvasDoc(conversationId: string, content: string, lang: string) {
  const doc = await api.invoke('canvas:create', { conversationId, title: titleFor(content, lang), lang: lang || 'markdown', content });
  return doc.id;
}

type Tab = 'edit' | 'preview' | 'run' | 'diff' | 'history';

export function CanvasPanel({
  conversationId,
  docId,
  onSelectDoc,
  onClose,
  onAskEdit,
  sandboxBotId = null,
}: {
  /** The bot whose Linux sandbox runs code ("Run" tab), or null when it has none. */
  sandboxBotId?: string | null;
  conversationId: string;
  docId: string;
  onSelectDoc: (id: string) => void;
  onClose: () => void;
  /** Sends an edit request to the chat and resolves with the model's replacement text. */
  onAskEdit: (selection: string, instruction: string, doc: CanvasDoc) => Promise<string>;
}) {
  const [docs, setDocs] = useState<CanvasDoc[]>([]);
  const [doc, setDoc] = useState<CanvasDoc | null>(null);
  const [draft, setDraft] = useState('');
  const [versions, setVersions] = useState<CanvasVersion[]>([]);
  const [tab, setTab] = useState<Tab>('edit');
  const [diffAt, setDiffAt] = useState<number | null>(null);
  const [selection, setSelection] = useState<{ start: number; end: number } | null>(null);
  const [instruction, setInstruction] = useState('');
  const [asking, setAsking] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [previewUrl, setPreviewUrl] = useState<string | null>(null);
  const [run, setRun] = useState<{ busy: boolean; code: number | null; output: string } | null>(null);
  const area = useRef<HTMLTextAreaElement>(null);
  const saveTimer = useRef<ReturnType<typeof setTimeout> | null>(null);

  useEffect(() => {
    let live = true;
    void (async () => {
      const all = await api.invoke('canvas:list', { conversationId });
      const d = all.find((x) => x.id === docId) ?? null;
      const vs = d ? await api.invoke('canvas:versions', { docId: d.id }) : [];
      if (!live) return;
      setDocs(all);
      setDoc(d);
      setDraft(d?.content ?? '');
      setVersions(vs);
    })();
    return () => {
      live = false;
    };
  }, [conversationId, docId]);

  const save = useCallback(
    async (content: string, note: string | null) => {
      if (!doc) return;
      const updated = await api.invoke('canvas:save', { docId: doc.id, content, note });
      setDoc(updated);
      setVersions(await api.invoke('canvas:versions', { docId: doc.id }));
    },
    [doc],
  );

  // Typing autosaves as one version after a pause.
  const onType = (v: string) => {
    setDraft(v);
    if (saveTimer.current) clearTimeout(saveTimer.current);
    saveTimer.current = setTimeout(() => void save(v, 'Edited by you'), 1200);
  };
  useEffect(() => () => void (saveTimer.current && clearTimeout(saveTimer.current)), []);

  const lang = doc?.lang ?? 'markdown';
  const canPreview = PREVIEWABLE.has(lang.toLowerCase());

  useEffect(() => {
    if (tab !== 'preview' || !canPreview) return;
    const t = setTimeout(() => void api.invoke('canvas:preview', { html: previewDocument(lang, draft) }).then((r) => setPreviewUrl(r.url)), 250);
    return () => clearTimeout(t);
  }, [tab, canPreview, lang, draft]);

  const diff = useMemo(() => {
    if (tab !== 'diff' || versions.length < 2) return null;
    const i = diffAt ?? versions.length - 1;
    return { i, lines: diffLines(versions[Math.max(0, i - 1)]!.content, versions[i]!.content) };
  }, [tab, versions, diffAt]);

  async function askEdit(e: React.FormEvent) {
    e.preventDefault();
    if (!doc || !selection || !instruction.trim()) return;
    setAsking(true);
    setError(null);
    try {
      const selected = draft.slice(selection.start, selection.end);
      const replacement = await onAskEdit(selected, instruction.trim(), doc);
      const next = draft.slice(0, selection.start) + replacement + draft.slice(selection.end);
      setDraft(next);
      await save(next, `zer0bot: ${instruction.trim().slice(0, 80)}`);
      setSelection(null);
      setInstruction('');
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err));
    } finally {
      setAsking(false);
    }
  }

  const TABS: { id: Tab; label: string; Icon: typeof Eye; show: boolean }[] = [
    { id: 'edit', label: 'Edit', Icon: Code2, show: true },
    { id: 'preview', label: 'Preview', Icon: Eye, show: true },
    { id: 'run', label: 'Run', Icon: Play, show: !!sandboxBotId && !!canvasRunner(lang) },
    { id: 'diff', label: 'Changes', Icon: FileDiff, show: versions.length > 1 },
    { id: 'history', label: 'History', Icon: History, show: true },
  ];

  return (
    <aside aria-label="Canvas" className="z-fade-in flex h-full min-w-0 flex-col border-l border-border bg-surface">
      {/* Draggable title area; on Windows/Linux the native window controls sit over the right edge. */}
      <header className={`drag flex h-12 shrink-0 items-center gap-2 border-b border-border/60 px-3 ${navigator.userAgent.includes('Mac') ? '' : 'pr-[150px]'} [&_button]:[-webkit-app-region:no-drag] [&_select]:[-webkit-app-region:no-drag]`}>
        {docs.length > 1 ? (
          <select aria-label="Canvas document" value={docId} onChange={(e) => onSelectDoc(e.target.value)} className="max-w-48 truncate rounded-lg bg-transparent px-1 text-sm font-semibold outline-none hover:bg-surface-2">
            {docs.map((d) => (
              <option key={d.id} value={d.id}>
                {d.title}
              </option>
            ))}
          </select>
        ) : (
          <span className="truncate text-sm font-semibold">{doc?.title ?? ' '}</span>
        )}
        <span className="rounded-md bg-surface-2 px-1.5 py-0.5 font-mono text-[0.6875rem] text-muted">{lang}</span>
        <span className="text-[0.6875rem] tabular-nums text-muted">v{versions.length}</span>
        <span className="flex-1" />
        <div role="tablist" aria-label="Canvas view" className="flex rounded-full border border-border p-0.5">
          {TABS.filter((t) => t.show).map(({ id, label, Icon }) => (
            <button key={id} type="button" role="tab" aria-selected={tab === id} onClick={() => setTab(id)} title={label} className={`flex items-center gap-1 rounded-full px-2 py-1 text-xs ${tab === id ? 'bg-surface-2 text-fg' : 'text-muted hover:text-fg'}`}>
              <Icon size={12} aria-hidden="true" /> <span className="hidden xl:inline">{label}</span>
            </button>
          ))}
        </div>
        <button
          type="button"
          onClick={() => doc && void api.invoke('files:saveText', { defaultName: `${doc.title.replace(/[^\w\- ]+/g, '').trim() || 'canvas'}.${EXT[lang] ?? 'txt'}`, content: draft })}
          aria-label="Save to disk"
          title="Save to disk"
          className="rounded-full p-1.5 text-muted hover:bg-surface-2 hover:text-fg"
        >
          <Download size={14} />
        </button>
        <button type="button" onClick={onClose} aria-label="Close canvas (Ctrl+.)" title="Close canvas (Ctrl+.)" className="rounded-full p-1.5 text-muted hover:bg-surface-2 hover:text-fg">
          <X size={14} />
        </button>
      </header>

      <div className="relative min-h-0 flex-1">
        {!doc ? (
          <div className="flex flex-col gap-2 p-4">
            {[0, 1, 2, 3].map((i) => (
              <Skeleton key={i} className="h-3" />
            ))}
          </div>
        ) : tab === 'edit' ? (
          <textarea
            ref={area}
            aria-label={`Edit ${doc.title}`}
            value={draft}
            spellCheck={lang === 'markdown'}
            onChange={(e) => onType(e.target.value)}
            onSelect={(e) => {
              const t = e.currentTarget;
              setSelection(t.selectionEnd - t.selectionStart > 0 ? { start: t.selectionStart, end: t.selectionEnd } : null);
            }}
            className={`z-scroll h-full w-full resize-none bg-transparent p-4 outline-none ${lang === 'markdown' ? 'text-[0.9375rem] leading-relaxed' : 'font-mono text-[0.8125rem] leading-6'}`}
          />
        ) : tab === 'preview' ? (
          canPreview ? (
            previewUrl ? (
              // Opaque origin + CSP from the zpreview protocol: scripts run, but no network and no app access.
              <iframe title="Live preview" src={previewUrl} sandbox="allow-scripts" className="h-full w-full bg-white" />
            ) : (
              <div className="flex h-full items-center justify-center">
                <Loader2 size={18} className="animate-spin text-muted" aria-label="Loading preview" />
              </div>
            )
          ) : (
            <div className="z-scroll markdown h-full overflow-y-auto p-5 text-[0.9375rem] leading-relaxed">
              <Markdown text={lang === 'markdown' ? draft : `\`\`\`${lang}\n${draft}\n\`\`\``} />
            </div>
          )
        ) : tab === 'run' && sandboxBotId ? (
          <div className="flex h-full flex-col">
            <div className="flex items-center gap-2 border-b border-border px-3 py-2">
              <button
                type="button"
                disabled={run?.busy}
                onClick={() => {
                  setRun({ busy: true, code: null, output: '' });
                  void api
                    .invoke('sandbox:runCode', { botId: sandboxBotId, lang, code: draft })
                    .then((r) => setRun({ busy: false, ...r }))
                    .catch((err: unknown) => setRun({ busy: false, code: null, output: err instanceof Error ? err.message : String(err) }));
                }}
                className="flex items-center gap-1.5 rounded-full bg-fg px-3 py-1.5 text-xs font-semibold text-bg disabled:opacity-50"
              >
                {run?.busy ? <Loader2 size={13} className="animate-spin" aria-hidden="true" /> : <Play size={13} aria-hidden="true" />} Run
              </button>
              <span className="text-xs text-muted">In this bot’s Linux computer. The first run of a language installs it.</span>
            </div>
            <pre role="log" aria-live="polite" aria-label="Output" className="z-scroll min-h-0 flex-1 overflow-auto whitespace-pre-wrap p-3 font-mono text-[0.8125rem]">
              {run ? (run.busy ? 'Running…' : run.output || '(no output)') : 'Press Run to execute this code.'}
              {run && !run.busy && run.code !== null && <span className={`block pt-2 text-xs ${run.code === 0 ? 'text-muted' : 'text-red-400'}`}>Exited with code {run.code}</span>}
            </pre>
          </div>
        ) : tab === 'diff' && diff ? (
          <div className="z-scroll h-full overflow-auto font-mono text-[0.8125rem]">
            <div className="sticky top-0 flex items-center gap-2 border-b border-border bg-surface px-3 py-1.5 text-xs text-muted">
              <span>
                v{diff.i} → v{diff.i + 1}: {versions[diff.i]?.note ?? 'Edited'}
              </span>
            </div>
            {diff.lines.map((l, k) => (
              <div key={k} className={`whitespace-pre-wrap px-3 ${l.kind === 'add' ? 'bg-emerald-500/12 text-emerald-300' : l.kind === 'del' ? 'bg-red-500/12 text-red-300 line-through decoration-red-400/50' : 'text-muted'}`}>
                <span aria-hidden="true" className="mr-2 inline-block w-3 select-none">
                  {l.kind === 'add' ? '+' : l.kind === 'del' ? '−' : ' '}
                </span>
                <span className="sr-only">{l.kind === 'add' ? 'Added: ' : l.kind === 'del' ? 'Removed: ' : ''}</span>
                {l.text || ' '}
              </div>
            ))}
          </div>
        ) : (
          <ol className="z-scroll flex h-full flex-col-reverse gap-1 overflow-y-auto p-3" aria-label="Versions">
            {versions.map((v, i) => (
              <li key={v.id} className="flex items-center gap-2 rounded-xl border border-border bg-surface-2/40 px-3 py-2 text-sm">
                <span className="font-mono text-xs text-muted">v{i + 1}</span>
                <span className="min-w-0 flex-1 truncate">{v.note ?? 'Edited'}</span>
                <span className="text-xs text-muted">{new Date(v.createdAt).toLocaleTimeString([], { hour: 'numeric', minute: '2-digit' })}</span>
                {i > 0 && (
                  <button type="button" onClick={() => (setDiffAt(i), setTab('diff'))} className="rounded px-1.5 py-0.5 text-xs text-muted hover:text-fg">
                    Changes
                  </button>
                )}
                {i < versions.length - 1 && (
                  <button
                    type="button"
                    onClick={() => {
                      setDraft(v.content);
                      void save(v.content, `Restored v${i + 1}`);
                      setTab('edit');
                    }}
                    className="flex items-center gap-1 rounded px-1.5 py-0.5 text-xs text-muted hover:text-fg"
                  >
                    <RotateCcw size={11} aria-hidden="true" /> Restore
                  </button>
                )}
                {i === versions.length - 1 && <Check size={13} className="text-accent" aria-label="Current" />}
              </li>
            ))}
          </ol>
        )}

        {tab === 'edit' && selection && (
          <form onSubmit={(e) => void askEdit(e)} className="z-pop-in absolute inset-x-3 bottom-3 flex items-center gap-2 rounded-2xl border border-accent/40 bg-surface/95 p-2 shadow-2xl backdrop-blur-xl">
            <Sparkles size={15} className="ml-1 shrink-0 text-accent" aria-hidden="true" />
            <label htmlFor="canvas-ask" className="sr-only">
              Ask zer0bot to edit the selection
            </label>
            <input
              id="canvas-ask"
              autoFocus
              value={instruction}
              onChange={(e) => setInstruction(e.target.value)}
              placeholder={`Edit ${selection.end - selection.start} selected characters: make it shorter, fix the bug…`}
              className="min-w-0 flex-1 bg-transparent text-sm outline-none placeholder:text-muted"
            />
            <button type="submit" disabled={asking || !instruction.trim()} className="z-press flex shrink-0 items-center gap-1 rounded-full bg-accent px-3 py-1.5 text-xs font-semibold text-on-accent disabled:opacity-40">
              {asking ? <Loader2 size={12} className="animate-spin" aria-hidden="true" /> : null}
              {asking ? 'Editing…' : 'Edit selection'}
            </button>
          </form>
        )}
        {error && <p role="alert" className="absolute inset-x-3 top-3 rounded-xl bg-red-500/10 px-3 py-2 text-sm text-red-300">{error}</p>}
      </div>
    </aside>
  );
}
