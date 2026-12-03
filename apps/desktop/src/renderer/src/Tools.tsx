import { useEffect, useState } from 'react';
import {
  BookMarked, Download, FileDown, FilePen, Terminal, Calculator, CalendarClock, ChevronRight, CloudSun, Code2, Coins, FileText, FolderOpen, FolderPlus, Globe, Link2, Loader2, ShieldAlert, ShieldCheck, Trash2, Wrench, type LucideIcon,
} from 'lucide-react';
import type { IpcEvents, StoredPart, ToolsConfig } from '@zer0bot/core';
import { api, useEvent } from './api';
import { Field, inputClass } from './Dialog';
import { EmbeddingSettings } from './Knowledge';
import { McpSettings } from './McpSettings';

type Approval = IpcEvents['tool:approval'];
type ToolResultPart = Extract<StoredPart, { type: 'tool_result' }>;

const ICONS: Record<string, LucideIcon> = {
  knowledge_search: BookMarked,
  calculator: Calculator,
  date_time: CalendarClock,
  web_search: Globe,
  read_url: Link2,
  weather: CloudSun,
  currency_convert: Coins,
  code_runner: Code2,
  local_files: FolderOpen,
  sandbox_run: Terminal,
  sandbox_write_file: FilePen,
  sandbox_read_file: FileText,
  sandbox_share_file: FileDown,
};
/** Icon for a tool (MCP and unknown tools get a wrench). */
function ToolIcon({ name, size }: { name: string; size: number }) {
  const Known = ICONS[name];
  return Known ? <Known size={size} aria-hidden="true" /> : <Wrench size={size} aria-hidden="true" />;
}

/** Hides text-based <tool_call> blocks (models without native tool calling). */
/** Our own tool names; only these count as an echoed tool catalog, so normal lists are never touched. */
const TOOL = '(?:sandbox_run|sandbox_write_file|sandbox_read_file|sandbox_share_file|calculator|date_time|read_url|web_search|weather|currency_convert|code_runner|local_files|knowledge_search|remember|mcp_[a-z0-9_]+)';
const ECHOED_SIGNATURE = new RegExp(`^\\s*-\\s*${TOOL}\\([^)\\n]*\\):.*$`, 'gim');
const ECHOED_LEGACY = new RegExp(`^\\s*-?\\s*${TOOL}:.*\\n\\s*parameters \\(JSON Schema\\):.*$`, 'gim');

/** Hides tool-call markup, and tool-catalog lines a small model may echo back from its instructions. */
export const stripToolBlocks = (text: string) =>
  text
    .replace(/<tool_call>[\s\S]*?(<\/tool_call>|$)/g, '')
    .replace(ECHOED_SIGNATURE, '')
    .replace(ECHOED_LEGACY, '')
    .replace(/\n{3,}/g, '\n\n')
    .trim();

const pretty = (json: string) => {
  try {
    return JSON.stringify(JSON.parse(json), null, 2);
  } catch {
    return json;
  }
};

/** "⚙ Used: web_search" card with the call's input and the tool's output. */
export function ToolCallCard({ call, result, step, botId }: { call: { name: string; arguments: string }; result?: ToolResultPart; step?: number; botId?: string }) {
  const status = !result ? 'running' : result.isError ? 'error' : 'done';
  const card = (
    <details className="group/tool w-full overflow-hidden rounded-2xl border border-border/80 bg-surface-2/40 text-sm">
      <summary className="flex cursor-pointer select-none items-center gap-2 px-3 py-2 text-muted hover:text-fg">
        <ChevronRight size={13} className="transition-transform duration-200 group-open/tool:rotate-90" aria-hidden="true" />
        <span className={`flex h-6 w-6 items-center justify-center rounded-lg ${status === 'error' ? 'bg-red-500/10 text-red-400' : 'bg-accent/10 text-accent'}`}>
          {status === 'running' ? <Loader2 size={13} className="animate-spin" aria-hidden="true" /> : <ToolIcon name={call.name} size={13} />}
        </span>
        <span>
          {step !== undefined && <span className="mr-1 text-xs text-muted">Step {step}</span>}
          Used <span className="font-mono text-xs text-fg">{call.name}</span>
        </span>
        {status === 'error' && <span className="text-xs text-red-400">failed</span>}
      </summary>
      <div className="flex flex-col gap-2 border-t border-border/60 px-3 py-2">
        <div>
          <p className="mb-1 text-[0.6875rem] font-medium uppercase tracking-wide text-muted">Input</p>
          <pre className="max-h-48 overflow-auto rounded-lg bg-bg p-2 font-mono text-xs">{pretty(call.arguments)}</pre>
        </div>
        {result && (
          <div>
            <p className="mb-1 text-[0.6875rem] font-medium uppercase tracking-wide text-muted">Output</p>
            <pre className={`max-h-64 overflow-auto whitespace-pre-wrap rounded-lg bg-bg p-2 font-mono text-xs ${result.isError ? 'text-red-400' : ''}`}>{result.content}</pre>
          </div>
        )}
      </div>
    </details>
  );
  if (call.name !== 'sandbox_share_file' || status !== 'done' || !botId) return card;
  return (
    <div className="flex w-full flex-col gap-1.5">
      {card}
      <SharedFile botId={botId} path={String(argsOf(call.arguments)['path'] ?? '')} />
    </div>
  );
}

const argsOf = (json: string): Record<string, unknown> => {
  try {
    return JSON.parse(json) as Record<string, unknown>;
  } catch {
    return {};
  }
};

/** A file the bot handed over from its Linux computer, with a Save button (native save dialog). */
function SharedFile({ botId, path }: { botId: string; path: string }) {
  const [state, setState] = useState<'idle' | 'saving' | 'saved' | 'error'>('idle');
  const name = path.split('/').pop() || path;
  const save = async () => {
    setState('saving');
    try {
      setState((await api.invoke('sandbox:download', { botId, path })).saved ? 'saved' : 'idle');
    } catch {
      setState('error');
    }
  };
  return (
    <div className="flex items-center gap-2 rounded-2xl border border-border bg-surface-2/50 px-3 py-2 text-sm">
      <FileDown size={16} className="shrink-0 text-accent" aria-hidden="true" />
      <span className="min-w-0 flex-1 truncate font-mono text-xs" title={path}>{name}</span>
      <span role="status" className="text-xs text-muted">{state === 'saved' ? 'Saved' : state === 'error' ? 'Couldn’t save' : ''}</span>
      <button type="button" onClick={() => void save()} disabled={state === 'saving'} aria-label={`Save ${name} to this computer`} className="flex items-center gap-1.5 rounded-lg px-2 py-1 text-xs text-muted hover:bg-surface-2 hover:text-fg disabled:opacity-50">
        {state === 'saving' ? <Loader2 size={12} className="animate-spin" aria-hidden="true" /> : <Download size={12} aria-hidden="true" />} Save
      </button>
    </div>
  );
}

/** Numbered source cards under an answer. */
export function Sources({ citations }: { citations: { url: string; title?: string }[] }) {
  const unique = [...new Map(citations.map((c) => [c.url, c])).values()];
  if (!unique.length) return null;
  return (
    <div className="flex w-full flex-wrap gap-1.5 pt-1" aria-label="Sources">
      {unique.slice(0, 12).map((c, i) => {
        let host = c.url;
        try {
          host = new URL(c.url).hostname.replace(/^www\./, '');
        } catch {
          /* not a URL (e.g. a local file label) */
        }
        if (c.url.startsWith('file:')) {
          return (
            <span key={c.url} className="z-fade-up flex max-w-64 items-center overflow-hidden rounded-xl border border-border bg-surface-2/50 text-xs text-muted" style={{ animationDelay: `${i * 30}ms` }}>
              <button type="button" onClick={() => void api.invoke('knowledge:open', { url: c.url })} title={`Open ${c.title ?? 'file'}`} className="flex min-w-0 items-center gap-1.5 px-2 py-1 hover:text-fg">
                <span className="flex h-4 w-4 shrink-0 items-center justify-center rounded bg-accent/15 text-[0.625rem] font-semibold text-accent">{i + 1}</span>
                <FileText size={11} className="shrink-0" aria-hidden="true" />
                <span className="truncate">{c.title}</span>
              </button>
              <button type="button" onClick={() => void api.invoke('knowledge:open', { url: c.url, reveal: true })} aria-label={`Show ${c.title ?? 'file'} in folder`} title="Show in folder" className="flex min-h-[24px] min-w-[28px] items-center justify-center border-l border-border hover:text-fg">
                <FolderOpen size={11} />
              </button>
            </span>
          );
        }
        return (
          <a
            key={c.url}
            href={c.url}
            target="_blank"
            rel="noreferrer noopener"
            title={c.title ?? c.url}
            className="z-fade-up flex max-w-60 items-center gap-1.5 rounded-xl border border-border bg-surface-2/50 px-2 py-1 text-xs text-muted transition-colors duration-150 hover:border-muted hover:text-fg"
            style={{ animationDelay: `${i * 30}ms` }}
          >
            <span className="flex h-4 w-4 shrink-0 items-center justify-center rounded bg-accent/15 text-[0.625rem] font-semibold text-accent">{i + 1}</span>
            <span className="truncate">{c.title || host}</span>
            <span className="shrink-0 text-muted">{host}</span>
          </a>
        );
      })}
    </div>
  );
}

const RISK_TEXT: Record<string, string> = {
  external: 'This sends data to an outside service.',
  execute: 'This runs code or acts outside zer0bot.',
};

/** Pending tool approvals for one conversation. */
export function useApprovals(conversationId: string | null) {
  const [items, setItems] = useState<Approval[]>([]);
  useEvent('tool:approval', (a) => {
    if (a.conversationId === conversationId) setItems((xs) => [...xs, a]);
  });
  useEvent('tool:approval-done', ({ requestId }) => setItems((xs) => xs.filter((x) => x.requestId !== requestId)));
  return items;
}

export function ApprovalCard({ a }: { a: Approval }) {
  const respond = (decision: 'allow' | 'always' | 'deny') => void api.invoke('tool:respond', { requestId: a.requestId, decision });
  return (
    <div role="alertdialog" aria-label={`Allow ${a.title}?`} className="z-pop-in flex w-full max-w-[85%] flex-col gap-2 self-start rounded-2xl border border-amber-400/40 bg-amber-400/5 p-3">
      <div className="flex items-center gap-2 text-sm">
        <ShieldAlert size={16} className="text-amber-400" aria-hidden="true" />
        <span className="font-semibold">Allow {a.title}?</span>
        <span className="flex items-center gap-1 rounded-full bg-surface-2 px-2 py-0.5 font-mono text-[0.6875rem] text-muted">
          <ToolIcon name={a.tool} size={11} /> {a.tool}
        </span>
      </div>
      <p className="text-xs text-muted">{RISK_TEXT[a.risk] ?? 'This tool needs your OK.'}</p>
      <pre className="max-h-40 overflow-auto rounded-lg bg-bg p-2 font-mono text-xs">{pretty(a.args)}</pre>
      <div className="flex flex-wrap gap-2">
        <button type="button" autoFocus onClick={() => respond('allow')} className="z-press rounded-full bg-fg px-3 py-1.5 text-xs font-semibold text-bg">
          Allow once
        </button>
        <button type="button" onClick={() => respond('always')} className="flex items-center gap-1 rounded-full border border-border px-3 py-1.5 text-xs hover:bg-surface-2">
          <ShieldCheck size={12} aria-hidden="true" /> Always allow {a.tool}
        </button>
        <button type="button" onClick={() => respond('deny')} className="rounded-full px-3 py-1.5 text-xs text-muted hover:text-red-400">
          Deny
        </button>
      </div>
    </div>
  );
}

/** Settings → Tools: web search provider, shared folders, trusted tools, agent step limit. */
export function ToolsSettings() {
  const [cfg, setCfg] = useState<ToolsConfig | null>(null);
  const [kind, setKind] = useState<'local' | 'free' | 'tavily' | 'brave' | 'searxng' | ''>('');
  const [key, setKey] = useState('');
  const [url, setUrl] = useState('');
  const [saved, setSaved] = useState(false);
  const load = () =>
    void api.invoke('tools:config').then((c) => {
      setCfg(c);
      setKind(c.search?.kind ?? '');
      setUrl(c.search?.baseUrl ?? '');
    });
  useEffect(load, []);
  if (!cfg) return null;

  const saveSearch = async () => {
    await api.invoke('tools:setSearch', { kind: kind || null, ...(key && { apiKey: key }), ...(kind === 'searxng' && url && { baseUrl: url }) });
    setKey('');
    setSaved(true);
    setTimeout(() => setSaved(false), 1500);
    load();
  };

  return (
    <div className="flex flex-col gap-6">
      <section className="flex flex-col gap-2">
        <h3 className="text-sm font-semibold">Web search</h3>
        <p className="text-xs text-muted">Used by the web_search tool, which every bot can use on its own.</p>
        <div className="flex flex-wrap gap-2" role="radiogroup" aria-label="Search provider">
          {(
            [
              ['', 'Off'],
              ['local', 'zer0bot search (free, private)'],
              ['free', 'Wikipedia only'],
              ['searxng', 'My SearXNG'],
              ['brave', 'Brave Search'],
              ['tavily', 'Tavily'],
            ] as const
          ).map(([k, label]) => (
            <button
              key={k}
              type="button"
              role="radio"
              aria-checked={kind === k}
              onClick={() => setKind(k)}
              className={`rounded-full border px-3 py-1.5 text-sm ${kind === k ? 'border-accent text-accent' : 'border-border text-muted hover:text-fg'}`}
            >
              {label}
            </button>
          ))}
        </div>
        {kind === 'local' && <LocalSearchStatus />}
        {kind === 'free' && (
          <p className="rounded-xl bg-surface-2 px-3 py-2 text-xs text-muted">
            Wikipedia and DuckDuckGo instant answers through their official APIs. Good for facts, not for news or the wider web. zer0bot search covers the whole web, also free.
          </p>
        )}
        {(kind === 'tavily' || kind === 'brave') && (
          <p className="text-xs text-muted">{kind === 'brave' ? 'Brave’s free plan covers 2,000 searches a month.' : 'Tavily’s free plan covers 1,000 searches a month.'}</p>
        )}
        {(kind === 'tavily' || kind === 'brave') && (
          <Field label={`${kind === 'tavily' ? 'Tavily' : 'Brave'} API key`} htmlFor="search-key" hint={cfg.search?.masked ? `Saved: ${cfg.search.masked}` : undefined}>
            <input id="search-key" type="password" autoComplete="off" value={key} onChange={(e) => setKey(e.target.value)} placeholder={cfg.search?.masked ? 'Replace key…' : 'Paste API key'} className={inputClass} />
          </Field>
        )}
        {kind === 'searxng' && (
          <Field label="SearXNG URL" htmlFor="searx-url" hint="A SearXNG instance you already run elsewhere. Add json to search.formats in its settings.yml.">
            <input id="searx-url" value={url} onChange={(e) => setUrl(e.target.value)} placeholder="http://127.0.0.1:8888" className={inputClass} />
          </Field>
        )}
        <button type="button" onClick={() => void saveSearch()} className="z-press w-fit rounded-full bg-fg px-4 py-1.5 text-sm font-semibold text-bg">
          {saved ? 'Saved' : 'Save'}
        </button>
      </section>

      <McpSettings />

      <EmbeddingSettings />

      <section className="flex flex-col gap-2">
        <h3 className="text-sm font-semibold">Shared folders</h3>
        <p className="text-xs text-muted">Bots can read (never change) files inside these folders.</p>
        {cfg.grantedFolders.map((p) => (
          <div key={p} className="flex items-center gap-2 rounded-xl border border-border px-3 py-2 text-sm">
            <FolderOpen size={14} className="shrink-0 text-muted" aria-hidden="true" />
            <span className="min-w-0 flex-1 truncate" title={p}>
              {p}
            </span>
            <button type="button" aria-label={`Stop sharing ${p}`} onClick={() => void api.invoke('tools:removeFolder', { path: p }).then(load)} className="text-muted hover:text-red-400">
              <Trash2 size={13} />
            </button>
          </div>
        ))}
        <button type="button" onClick={() => void api.invoke('tools:addFolder').then(load)} className="flex w-fit items-center gap-2 rounded-xl border border-dashed border-border px-3 py-2 text-sm text-muted hover:text-fg">
          <FolderPlus size={14} aria-hidden="true" /> Share a folder…
        </button>
      </section>

      <section className="flex flex-col gap-2">
        <h3 className="text-sm font-semibold">Approvals</h3>
        <p className="text-xs text-muted">Tools that send data out or run code ask first. Tools you’ve set to “Always allow” run without asking.</p>
        <ul className="flex flex-col gap-1">
          {cfg.available
            .filter((t) => t.risk !== 'none')
            .map((t) => {
              const trusted = cfg.trustedTools.includes(t.name);
              return (
                <li key={t.name} className="flex items-center gap-2 text-sm">
                  {trusted ? <ShieldCheck size={14} className="text-accent" aria-hidden="true" /> : <ShieldAlert size={14} className="text-amber-400" aria-hidden="true" />}
                  <span className="flex-1">
                    {t.title} <span className="font-mono text-xs text-muted">{t.name}</span>
                  </span>
                  <button type="button" onClick={() => void api.invoke('tools:setTrusted', { name: t.name, trusted: !trusted }).then(load)} className="rounded-full px-2.5 py-1 text-xs text-muted hover:bg-surface-2 hover:text-fg">
                    {trusted ? 'Ask again' : 'Always allow'}
                  </button>
                </li>
              );
            })}
        </ul>
      </section>

      <section className="flex flex-col gap-2">
        <h3 className="text-sm font-semibold">Agent steps</h3>
        <label className="flex items-center gap-3 text-sm">
          <input
            type="range"
            min={1}
            max={30}
            value={cfg.stepLimit}
            onChange={(e) => {
              const limit = Number(e.target.value);
              setCfg({ ...cfg, stepLimit: limit });
              void api.invoke('tools:setStepLimit', { limit });
            }}
            className="flex-1 accent-[var(--z-accent)]"
            aria-label="Maximum tool steps per message"
          />
          <span className="w-24 text-right tabular-nums text-muted">{cfg.stepLimit} steps max</span>
        </label>
      </section>
    </div>
  );
}


const ENGINE_TEXT = {
  absent: 'Not set up yet.',
  installing: 'Setting up (first time only, about 1–2 minutes)…',
  starting: 'Starting…',
  ready: 'Ready.',
  error: 'Something went wrong.',
  unavailable: 'Can’t run on this computer.',
} as const;

/** zer0bot's own search engine: live status and a repair button. */
function LocalSearchStatus() {
  const [st, setSt] = useState<IpcEvents['search:status'] | null>(null);
  useEffect(() => {
    void api.invoke('search:status').then(setSt);
  }, []);
  useEvent('search:status', setSt);
  if (!st) return null;
  const busy = st.state === 'installing' || st.state === 'starting';
  return (
    <div className="flex flex-col gap-1.5 rounded-xl bg-surface-2 px-3 py-2 text-xs text-muted">
      <p>
        A private search engine (SearXNG) running on this computer. It searches Google, Bing, Brave, DuckDuckGo and more with no account, key or cost.
        Until it’s ready, searches use Wikipedia and DuckDuckGo answers.
      </p>
      <p role="status" className="flex items-center gap-1.5 text-fg">
        {busy ? <Loader2 size={12} className="animate-spin text-accent" aria-hidden="true" /> : st.state === 'ready' ? <ShieldCheck size={12} className="text-green-400" aria-hidden="true" /> : <ShieldAlert size={12} className="text-amber-400" aria-hidden="true" />}
        {ENGINE_TEXT[st.state]}
        {st.message && <span className="text-muted">{st.message}</span>}
      </p>
      {!busy && st.state !== 'unavailable' && (
        <button type="button" onClick={() => void api.invoke('search:repair')} className="w-fit rounded-full border border-border px-3 py-1 text-fg hover:border-accent">
          {st.state === 'ready' ? 'Reinstall' : st.state === 'absent' ? 'Set up now' : 'Repair'}
        </button>
      )}
    </div>
  );
}
