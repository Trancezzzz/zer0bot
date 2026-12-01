import { useEffect, useState } from 'react';
import { ChevronRight, Plug, Plus, RefreshCw, Trash2 } from 'lucide-react';
import type { McpServerConfig, McpServerStatus } from '@zer0bot/core';
import { api, useEvent } from './api';
import { cleanError } from './ChatPane';
import { Field, inputClass } from './Dialog';
import { Skeleton } from './Ring';

type Row = { config: McpServerConfig; status: McpServerStatus; hasSecrets: boolean };

const DOT: Record<McpServerStatus['status'], string> = {
  connected: 'bg-emerald-400',
  connecting: 'z-pulse bg-amber-400',
  disconnected: 'bg-muted',
  error: 'bg-red-400',
  disabled: 'bg-border',
};

/** Splits a command line into arguments, honouring "double" and 'single' quotes. */
export function splitArgs(s: string): string[] {
  return [...s.matchAll(/"([^"]*)"|'([^']*)'|(\S+)/g)].map((m) => m[1] ?? m[2] ?? m[3]!);
}
/** KEY=VALUE (env) or Key: Value (headers), one per line. */
const parsePairs = (s: string, sep: '=' | ':') =>
  Object.fromEntries(
    s
      .split('\n')
      .map((l) => l.trim())
      .filter(Boolean)
      .map((l) => {
        const i = l.indexOf(sep);
        return i > 0 ? [l.slice(0, i).trim(), l.slice(i + 1).trim()] : [l, ''];
      }),
  );

export function McpSettings() {
  const [rows, setRows] = useState<Row[] | null>(null);
  const [adding, setAdding] = useState(false);
  const load = () => void api.invoke('mcp:list').then(setRows);
  useEffect(load, []);
  useEvent('mcp:changed', load);

  return (
    <section className="flex flex-col gap-2">
      <div className="flex items-center gap-2">
        <Plug size={14} className="text-accent" aria-hidden="true" />
        <h3 className="text-sm font-semibold">MCP servers</h3>
      </div>
      <p className="text-xs text-muted">Connect Model Context Protocol servers to give bots more tools. Their tools ask before running unless you trust them.</p>
      {rows === null && <Skeleton className="h-14 rounded-xl" />}
      {rows?.map((r) => <ServerRow key={r.config.id} row={r} onChanged={load} />)}
      {adding ? (
        <ServerForm onDone={() => (setAdding(false), load())} />
      ) : (
        <button type="button" onClick={() => setAdding(true)} className="flex w-fit items-center gap-1.5 rounded-xl border border-dashed border-border px-3 py-2 text-sm text-muted hover:text-fg">
          <Plus size={14} aria-hidden="true" /> Add MCP server
        </button>
      )}
    </section>
  );
}

function ServerRow({ row: { config: c, status: s }, onChanged }: { row: Row; onChanged: () => void }) {
  const [confirm, setConfirm] = useState(false);
  return (
    <div className="flex flex-col gap-1 rounded-xl border border-border bg-surface-2/50 px-3 py-2">
      <div className="flex items-center gap-2 text-sm">
        <span className={`h-2 w-2 shrink-0 rounded-full ${DOT[s.status]}`} aria-hidden="true" />
        <span className="font-medium">{c.name}</span>
        <span className="min-w-0 flex-1 truncate font-mono text-[0.6875rem] text-muted" title={c.transport === 'stdio' ? [c.command, ...(c.args ?? [])].join(' ') : c.url}>
          {c.transport === 'stdio' ? [c.command, ...(c.args ?? [])].join(' ') : c.url}
        </span>
        <span className="text-xs text-muted">{s.status === 'connected' ? `${s.tools.length} tools` : s.status}</span>
        <label className="flex h-6 w-6 items-center justify-center text-xs text-muted" title="Enabled">
          <input
            type="checkbox"
            checked={c.enabled}
            onChange={(e) => void api.invoke('mcp:save', { ...c, enabled: e.target.checked }).then(onChanged)}
            aria-label={`Enable ${c.name}`}
            className="h-3.5 w-3.5 accent-[var(--z-accent)]"
          />
        </label>
        <button type="button" aria-label={`Reconnect ${c.name}`} title="Reconnect" onClick={() => void api.invoke('mcp:reconnect', { id: c.id })} className="flex h-6 w-6 items-center justify-center rounded-md text-muted hover:bg-surface-2 hover:text-fg">
          <RefreshCw size={12} />
        </button>
        <button
          type="button"
          aria-label={confirm ? `Confirm removing ${c.name}` : `Remove ${c.name}`}
          onBlur={() => setConfirm(false)}
          onClick={() => (confirm ? void api.invoke('mcp:remove', { id: c.id }).then(onChanged) : setConfirm(true))}
          className={`flex h-6 w-6 items-center justify-center rounded-md hover:bg-surface-2 ${confirm ? 'text-red-400' : 'text-muted hover:text-red-400'}`}
        >
          <Trash2 size={12} />
        </button>
      </div>
      {s.error && <p className="text-xs text-red-400">{s.error}</p>}
      {s.tools.length > 0 && (
        <details className="group/tools text-xs text-muted">
          <summary className="flex cursor-pointer items-center gap-1">
            <ChevronRight size={11} className="transition-transform group-open/tools:rotate-90" aria-hidden="true" /> Tools
          </summary>
          <ul className="mt-1 flex flex-wrap gap-1">
            {s.tools.map((t) => (
              <li key={t.name} className="rounded-md bg-surface px-1.5 py-0.5 font-mono" title={t.title}>
                {t.name}
              </li>
            ))}
          </ul>
        </details>
      )}
    </div>
  );
}

function ServerForm({ onDone }: { onDone: () => void }) {
  const [name, setName] = useState('');
  const [transport, setTransport] = useState<'stdio' | 'http'>('stdio');
  const [commandLine, setCommandLine] = useState('');
  const [url, setUrl] = useState('');
  const [env, setEnv] = useState('');
  const [headers, setHeaders] = useState('');
  const [error, setError] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);

  async function save(e: React.FormEvent) {
    e.preventDefault();
    setError(null);
    setSaving(true);
    try {
      const [command, ...args] = splitArgs(commandLine);
      await api.invoke('mcp:save', {
        name,
        transport,
        enabled: true,
        ...(transport === 'stdio' ? { command, args, ...(env.trim() && { secretEnv: parsePairs(env, '=') }) } : { url, ...(headers.trim() && { secretHeaders: parsePairs(headers, ':') }) }),
      });
      onDone();
    } catch (err) {
      setError(cleanError(err));
    } finally {
      setSaving(false);
    }
  }

  return (
    <form onSubmit={(e) => void save(e)} className="z-pop-in flex flex-col gap-3 rounded-xl border border-border p-3">
      <div className="grid grid-cols-[1fr_auto] items-end gap-2">
        <Field label="Name" htmlFor="mcp-name">
          <input id="mcp-name" required value={name} onChange={(e) => setName(e.target.value)} placeholder="GitHub" className={inputClass} />
        </Field>
        <div role="radiogroup" aria-label="Transport" className="flex rounded-full border border-border p-0.5 text-sm">
          {(['stdio', 'http'] as const).map((t) => (
            <button key={t} type="button" role="radio" aria-checked={transport === t} onClick={() => setTransport(t)} className={`rounded-full px-3 py-1 ${transport === t ? 'bg-surface-2 text-fg' : 'text-muted'}`}>
              {t === 'stdio' ? 'Command' : 'HTTP'}
            </button>
          ))}
        </div>
      </div>
      {transport === 'stdio' ? (
        <>
          <Field label="Command" htmlFor="mcp-cmd" hint="Runs on this computer, e.g. npx -y @modelcontextprotocol/server-filesystem C:\Notes">
            <input id="mcp-cmd" required value={commandLine} onChange={(e) => setCommandLine(e.target.value)} className={`${inputClass} font-mono text-xs`} />
          </Field>
          <Field label="Environment variables (optional, stored encrypted)" htmlFor="mcp-env" hint="One KEY=value per line.">
            <textarea id="mcp-env" rows={2} value={env} onChange={(e) => setEnv(e.target.value)} className={`${inputClass} font-mono text-xs`} />
          </Field>
        </>
      ) : (
        <>
          <Field label="Server URL" htmlFor="mcp-url">
            <input id="mcp-url" required type="url" value={url} onChange={(e) => setUrl(e.target.value)} placeholder="https://example.com/mcp" className={inputClass} />
          </Field>
          <Field label="Headers (optional, stored encrypted)" htmlFor="mcp-headers" hint="One Header: value per line, e.g. Authorization: Bearer …">
            <textarea id="mcp-headers" rows={2} value={headers} onChange={(e) => setHeaders(e.target.value)} className={`${inputClass} font-mono text-xs`} />
          </Field>
        </>
      )}
      {error && <p role="alert" className="text-sm text-red-400">{error}</p>}
      <div className="flex justify-end gap-2">
        <button type="button" onClick={onDone} className="rounded-full px-3 py-1.5 text-sm text-muted hover:text-fg">
          Cancel
        </button>
        <button type="submit" disabled={saving} className="z-press rounded-full bg-fg px-4 py-1.5 text-sm font-semibold text-bg disabled:opacity-50">
          {saving ? 'Connecting…' : 'Add and connect'}
        </button>
      </div>
    </form>
  );
}
