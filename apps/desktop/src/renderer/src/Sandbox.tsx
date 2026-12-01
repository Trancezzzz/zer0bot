import { useEffect, useRef, useState } from 'react';
import { ArrowUp, Bot, CheckCircle2, ChevronRight, Download, File, Folder, Loader2, Monitor, RefreshCw, Terminal, Trash2, Upload, User, X, XCircle } from 'lucide-react';
import type { SandboxActivity, SandboxFile } from '@zer0bot/core';
import { api, useEvent } from './api';
import { cleanError } from './ChatPane';
import { inputClass } from './Dialog';

type Status = { backend: 'wsl' | 'docker' | 'podman' | null; reason: string | null; exists: boolean };
const BACKEND = { wsl: 'WSL 2 distro on this PC', docker: 'Docker container', podman: 'Podman container' } as const;

/** Bot editor → Linux sandbox: switch it on, choose full access, see status, create or delete it. */
export function SandboxPanel({
  botId,
  value,
  onChange,
}: {
  botId: string | null;
  value: { enabled: boolean; fullAccess: boolean };
  onChange: (v: { enabled: boolean; fullAccess: boolean }) => void;
}) {
  const [status, setStatus] = useState<Status | null>(null);
  const [busy, setBusy] = useState<null | 'create' | 'remove'>(null);
  const [confirm, setConfirm] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const refresh = () => botId && void api.invoke('sandbox:status', { botId }).then(setStatus);
  useEffect(() => {
    if (value.enabled && botId) void api.invoke('sandbox:status', { botId }).then(setStatus);
  }, [value.enabled, botId]);

  const act = async (kind: 'create' | 'remove', fn: () => Promise<void>) => {
    setBusy(kind);
    setError(null);
    try {
      await fn();
    } catch (err) {
      setError(cleanError(err));
    } finally {
      setBusy(null);
      refresh();
    }
  };

  return (
    <fieldset className="flex flex-col gap-3 rounded-xl border border-border p-3">
      <legend className="flex items-center gap-1.5 px-1 text-xs font-medium text-muted">
        <Terminal size={12} aria-hidden="true" /> Linux sandbox
      </legend>
      <label className="flex items-start gap-2 text-sm">
        <input type="checkbox" checked={value.enabled} onChange={(e) => onChange({ ...value, enabled: e.target.checked })} className="mt-0.5 h-4 w-4 accent-[var(--z-accent)]" />
        <span>
          Give this bot its own Linux computer
          <span className="block text-xs text-muted">A tiny Alpine Linux box just for this bot. It can run commands, install packages and keep files in /workspace. It can’t see this computer’s files.</span>
        </span>
      </label>

      {value.enabled && (
        <>
          <label className="flex items-start gap-2 text-sm">
            <input type="checkbox" checked={value.fullAccess} onChange={(e) => onChange({ ...value, fullAccess: e.target.checked })} className="mt-0.5 h-4 w-4 accent-[var(--z-accent)]" />
            <span>
              Full access: run commands without asking
              <span className="block text-xs text-muted">Everything stays inside the box, and every command is logged in the Computer panel. Off: you approve each command.</span>
            </span>
          </label>

          {!botId ? (
            <p className="text-xs text-muted">Its box is created the first time it runs a command.</p>
          ) : !status ? (
            <p className="flex items-center gap-2 text-xs text-muted"><Loader2 size={12} className="animate-spin" aria-hidden="true" /> Checking…</p>
          ) : !status.backend ? (
            <p role="alert" className="text-xs text-amber-400">No sandbox engine found. {status.reason}</p>
          ) : (
            <div className="flex flex-wrap items-center gap-2 text-xs">
              <span role="status" className={`rounded-full px-2.5 py-1 ${status.exists ? 'bg-accent/15 text-accent' : 'bg-surface-2 text-muted'}`}>
                {status.exists ? 'Ready' : 'Not created yet (made on first use)'}
              </span>
              <span className="text-muted">Alpine Linux · {BACKEND[status.backend]}</span>
              <span className="flex-1" />
              {!status.exists && (
                <button type="button" disabled={busy !== null} onClick={() => void act('create', () => api.invoke('sandbox:create', { botId }))} className="flex items-center gap-1.5 rounded-full border border-border px-3 py-1 hover:border-accent disabled:opacity-50">
                  {busy === 'create' && <Loader2 size={12} className="animate-spin" aria-hidden="true" />} {busy === 'create' ? 'Creating…' : 'Create now'}
                </button>
              )}
              {status.exists && (
                <button
                  type="button"
                  disabled={busy !== null}
                  onBlur={() => setConfirm(false)}
                  onClick={() => (confirm ? void act('remove', async () => {
                    await api.invoke('sandbox:remove', { botId });
                    setConfirm(false);
                  }) : setConfirm(true))}
                  className="flex items-center gap-1.5 rounded-full px-3 py-1 text-red-400 hover:bg-red-500/10 disabled:opacity-50"
                >
                  <Trash2 size={12} aria-hidden="true" /> {confirm ? 'Click again: erase the sandbox and /workspace' : 'Delete sandbox'}
                </button>
              )}
            </div>
          )}
          {error && <p role="alert" className="text-xs text-red-400">{error}</p>}
        </>
      )}
    </fieldset>
  );
}

/** Live activity for one bot's box: the log plus streaming updates. */
function useActivity(botId: string) {
  const [entries, setEntries] = useState<SandboxActivity[]>([]);
  useEffect(() => {
    let live = true;
    void api.invoke('sandbox:activity', { botId }).then((e) => live && setEntries(e));
    return () => {
      live = false;
    };
  }, [botId]);
  useEvent('sandbox:activity', (p) => {
    if (p.botId !== botId) return;
    setEntries((list) => {
      const i = list.findIndex((x) => x.id === p.entry.id);
      return i === -1 ? [...list, p.entry].slice(-300) : list.map((x, j) => (j === i ? p.entry : x));
    });
  });
  return entries;
}

/** Header button: opens the Computer panel and pulses while the bot's box is busy. */
export function ComputerButton({ botId, open, onToggle, onBotStarted }: { botId: string; open: boolean; onToggle: () => void; onBotStarted: () => void }) {
  const [running, setRunning] = useState(0);
  useEvent('sandbox:activity', (p) => {
    if (p.botId !== botId) return;
    setRunning((n) => Math.max(0, n + (p.entry.running ? (p.entry.output ? 0 : 1) : -1)));
    if (p.entry.running && !p.entry.output && p.entry.source === 'bot') onBotStarted();
  });
  const label = running ? 'Computer (working…)' : 'Computer: this bot’s Linux box';
  return (
    <button
      type="button"
      onClick={onToggle}
      aria-label={label}
      aria-pressed={open}
      title={label}
      className={`no-drag relative inline-flex h-8 w-8 items-center justify-center rounded-full transition-colors duration-150 hover:bg-surface-2 hover:text-fg ${open || running ? 'bg-accent/15 text-accent' : 'text-muted'}`}
    >
      <Monitor size={16} />
      {running > 0 && <span aria-hidden="true" className="absolute right-1 top-1 h-2 w-2 animate-pulse rounded-full bg-accent" />}
    </button>
  );
}

const ago = (t: number) => new Date(t).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit', second: '2-digit' });
const bytes = (n: number) => (n < 1024 ? `${n} B` : n < 1048576 ? `${(n / 1024).toFixed(1)} KB` : `${(n / 1048576).toFixed(1)} MB`);

/** Side panel: watch the bot's box work, type your own commands, and move files in and out. */
export function ComputerPanel({ botId, botName, onClose }: { botId: string; botName: string; onClose: () => void }) {
  const [tab, setTab] = useState<'activity' | 'files'>('activity');
  const entries = useActivity(botId);
  const [command, setCommand] = useState('');
  const [running, setRunning] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const list = useRef<HTMLOListElement>(null);
  const last = entries.at(-1);

  // Follow new output, like a terminal. (Braces: scrollTo() returns a Promise in current Chromium.)
  useEffect(() => {
    list.current?.scrollTo({ top: list.current.scrollHeight });
  }, [entries.length, last?.output]);

  const run = async () => {
    const cmd = command.trim();
    if (!cmd || running) return;
    setCommand('');
    setRunning(true);
    setError(null);
    try {
      await api.invoke('sandbox:exec', { botId, command: cmd });
    } catch (err) {
      setError(cleanError(err));
    } finally {
      setRunning(false);
    }
  };

  return (
    <aside aria-label={`${botName}’s computer`} className="z-fade-in flex h-full min-w-0 flex-col border-l border-border bg-surface">
      <header
        // Same as Canvas: a draggable title bar that leaves room for the window controls on Windows/Linux.
        className={`drag flex h-12 shrink-0 items-center gap-2 border-b border-border px-3 ${navigator.userAgent.includes('Mac') ? '' : 'pr-[150px]'} [&_button]:[-webkit-app-region:no-drag]`}
      >
        <Monitor size={15} className="text-accent" aria-hidden="true" />
        <h2 className="truncate text-sm font-semibold" title={`${botName}’s computer: Alpine Linux, files in /workspace`}>Computer</h2>
        <span className="flex-1" />
        <div role="tablist" aria-label="Computer view" className="flex rounded-full bg-surface-2 p-0.5 text-xs">
          {(['activity', 'files'] as const).map((t) => (
            <button key={t} type="button" role="tab" aria-selected={tab === t} onClick={() => setTab(t)} className={`rounded-full px-2.5 py-1 capitalize ${tab === t ? 'bg-bg text-fg' : 'text-muted hover:text-fg'}`}>
              {t}
            </button>
          ))}
        </div>
        <button type="button" onClick={onClose} aria-label="Close computer panel" className="rounded-full p-1 text-muted hover:bg-surface-2 hover:text-fg">
          <X size={15} />
        </button>
      </header>

      {tab === 'activity' ? (
        <>
          <ol ref={list} aria-label="Sandbox output" aria-live="polite" className="flex min-h-0 flex-1 flex-col gap-2 overflow-y-auto p-3 font-mono text-xs">
            {!entries.length && (
              <li className="m-auto max-w-xs text-center font-sans text-sm text-muted">
                {botName} has its own tiny Linux computer (Alpine, files in /workspace). It uses it on its own when that helps; every command and its output shows up here. You can type commands too.
              </li>
            )}
            {entries.map((e, i) => (
              <li key={e.id} className="rounded-lg border border-border/70 bg-bg">
                <details open={e.running || i === entries.length - 1}>
                  <summary className="flex cursor-pointer select-none items-center gap-2 px-2.5 py-1.5">
                    {e.source === 'bot' ? <Bot size={12} className="shrink-0 text-accent" aria-label={botName} /> : <User size={12} className="shrink-0 text-muted" aria-label="You" />}
                    <span className="min-w-0 flex-1 truncate text-fg">$ {e.command}</span>
                    {e.running ? (
                      <Loader2 size={12} className="shrink-0 animate-spin text-accent" aria-label="Running" />
                    ) : e.code === 0 ? (
                      <CheckCircle2 size={12} className="shrink-0 text-green-400" aria-label="Succeeded" />
                    ) : (
                      <span className="flex shrink-0 items-center gap-1 text-red-400"><XCircle size={12} aria-hidden="true" /> {e.code ?? 'error'}</span>
                    )}
                    <span className="shrink-0 font-sans text-[0.625rem] text-muted">{ago(e.at)}{e.ms != null && ` · ${(e.ms / 1000).toFixed(1)}s`}</span>
                  </summary>
                  {e.output && <pre className="max-h-64 overflow-auto whitespace-pre-wrap break-words border-t border-border/70 px-2.5 py-2 text-muted">{e.output.trimEnd()}</pre>}
                </details>
              </li>
            ))}
          </ol>
          {error && <p role="alert" className="px-3 pb-1 text-xs text-red-400">{error}</p>}
          <div className="flex gap-1.5 border-t border-border p-2">
            <input
              aria-label="Sandbox command"
              value={command}
              onChange={(e) => setCommand(e.target.value)}
              onKeyDown={(e) => {
                if (e.key === 'Enter') {
                  e.preventDefault();
                  void run();
                }
              }}
              placeholder="Type a command, e.g. apk add python3"
              className={`${inputClass} font-mono text-xs`}
            />
            <button type="button" onClick={() => void run()} aria-label="Run command" disabled={running || !command.trim()} className="flex h-9 w-9 shrink-0 items-center justify-center rounded-xl bg-fg text-bg disabled:opacity-30">
              {running ? <Loader2 size={14} className="animate-spin" /> : <ArrowUp size={15} />}
            </button>
          </div>
        </>
      ) : (
        <FilesView botId={botId} refreshKey={entries.filter((e) => !e.running).length} />
      )}
    </aside>
  );
}

function FilesView({ botId, refreshKey }: { botId: string; refreshKey: number }) {
  const [path, setPath] = useState('/workspace');
  const [files, setFiles] = useState<SandboxFile[] | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [note, setNote] = useState<string | null>(null);
  const [version, setVersion] = useState(0);

  useEffect(() => {
    let live = true;
    api.invoke('sandbox:list', { botId, path }).then(
      (f) => {
        if (!live) return;
        setFiles(f);
        setError(null);
      },
      (err: unknown) => live && setError(cleanError(err)),
    );
    return () => {
      live = false;
    };
  }, [botId, path, refreshKey, version]);

  const parts = path.split('/').filter(Boolean);
  const join = (name: string) => `${path.replace(/\/$/, '')}/${name}`;

  return (
    <div className="flex min-h-0 flex-1 flex-col">
      <div className="flex items-center gap-1 border-b border-border px-3 py-2 text-xs">
        <nav aria-label="Folder" className="flex min-w-0 flex-1 items-center gap-0.5 overflow-hidden">
          <button type="button" onClick={() => setPath('/')} className="rounded px-1 text-muted hover:text-fg">/</button>
          {parts.map((p, i) => (
            <span key={i} className="flex items-center gap-0.5">
              {i > 0 && <ChevronRight size={11} className="text-muted" aria-hidden="true" />}
              <button type="button" onClick={() => setPath(`/${parts.slice(0, i + 1).join('/')}`)} className="truncate rounded px-1 text-muted hover:text-fg">{p}</button>
            </span>
          ))}
        </nav>
        <button type="button" onClick={() => setVersion((v) => v + 1)} aria-label="Refresh files" className="rounded-full p-1 text-muted hover:bg-surface-2 hover:text-fg"><RefreshCw size={13} /></button>
        <button
          type="button"
          onClick={() =>
            void api.invoke('sandbox:upload', { botId, dir: path }).then(
              (r) => {
                if (r.uploaded) setNote(`Copied ${r.uploaded} file${r.uploaded === 1 ? '' : 's'} into ${path}`);
                setVersion((v) => v + 1);
              },
              (err: unknown) => setError(cleanError(err)),
            )
          }
          className="flex items-center gap-1 rounded-full border border-border px-2.5 py-1 hover:border-accent"
        >
          <Upload size={12} aria-hidden="true" /> Upload
        </button>
      </div>
      {note && <p role="status" className="px-3 pt-2 text-xs text-muted">{note}</p>}
      {error && <p role="alert" className="px-3 pt-2 text-xs text-red-400">{error}</p>}
      <ul aria-label="Files" className="min-h-0 flex-1 overflow-y-auto p-1.5 text-sm">
        {path !== '/' && (
          <li>
            <button type="button" onClick={() => setPath(path.replace(/\/[^/]+\/?$/, '') || '/')} className="flex w-full items-center gap-2 rounded-lg px-2 py-1.5 text-left text-muted hover:bg-surface-2">
              <Folder size={14} aria-hidden="true" /> ..
            </button>
          </li>
        )}
        {files === null && !error && <li className="flex items-center gap-2 px-2 py-1.5 text-xs text-muted"><Loader2 size={12} className="animate-spin" aria-hidden="true" /> Loading…</li>}
        {files?.length === 0 && <li className="px-2 py-6 text-center text-xs text-muted">Empty folder. Upload files, or ask the bot to create some.</li>}
        {files?.map((f) => (
          <li key={f.name} className="group flex items-center gap-2 rounded-lg px-2 py-1.5 hover:bg-surface-2">
            {f.dir ? <Folder size={14} className="shrink-0 text-accent" aria-hidden="true" /> : <File size={14} className="shrink-0 text-muted" aria-hidden="true" />}
            {f.dir ? (
              <button type="button" onClick={() => setPath(join(f.name))} className="min-w-0 flex-1 truncate text-left">{f.name}</button>
            ) : (
              <span className="min-w-0 flex-1 truncate">{f.name}</span>
            )}
            {!f.dir && <span className="shrink-0 text-xs text-muted">{bytes(f.size)}</span>}
            {!f.dir && (
              <button
                type="button"
                onClick={() => void api.invoke('sandbox:download', { botId, path: join(f.name) }).catch((err: unknown) => setError(cleanError(err)))}
                aria-label={`Save ${f.name} to this computer`}
                title="Save to this computer"
                className="rounded-full p-1 text-muted opacity-0 hover:text-fg focus-visible:opacity-100 group-hover:opacity-100"
              >
                <Download size={13} />
              </button>
            )}
          </li>
        ))}
      </ul>
    </div>
  );
}
