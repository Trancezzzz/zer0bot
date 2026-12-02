import { useEffect, useState } from 'react';
import { Check, Copy, RefreshCw, SquareTerminal } from 'lucide-react';
import type { LocalApiStatus } from '@zer0bot/core';
import { api } from './api';
import { inputClass, Toggle } from './Dialog';

/** Settings → General: the optional OpenAI-compatible server on 127.0.0.1. */
export function LocalApiSettings() {
  const [s, setS] = useState<LocalApiStatus | null>(null);
  const [port, setPort] = useState('');
  const [copied, setCopied] = useState<string | null>(null);
  useEffect(() => {
    void api.invoke('localApi:get').then((v) => {
      setS(v);
      setPort(String(v.port));
    });
  }, []);
  if (!s) return null;

  const portNum = Number(port);
  const portOk = Number.isInteger(portNum) && portNum >= 1024 && portNum <= 65535;
  const base = `http://127.0.0.1:${s.port}/v1`;
  const example = `curl ${base}/chat/completions \\\n  -H "Authorization: Bearer ${s.token}" \\\n  -H "Content-Type: application/json" \\\n  -d '{"model":"builtin/qwen3.5-4b","messages":[{"role":"user","content":"Hi"}]}'`;
  const copy = (key: string, text: string) => {
    void navigator.clipboard.writeText(text);
    setCopied(key);
    setTimeout(() => setCopied((c) => (c === key ? null : c)), 1500);
  };
  const copyBtn = (k: string, text: string, label: string) => (
    <button type="button" onClick={() => copy(k, text)} aria-label={label} title={label} className="shrink-0 rounded-full p-1.5 text-muted hover:bg-surface hover:text-fg">
      {copied === k ? <Check size={14} className="text-accent" /> : <Copy size={14} />}
    </button>
  );
  const state = s.error ? { text: s.error, cls: 'bg-red-500/10 text-red-400' } : s.running ? { text: 'Running', cls: 'bg-accent/15 text-accent' } : { text: 'Off', cls: 'bg-surface-2 text-muted' };

  return (
    <section aria-labelledby="localapi-title" className="flex flex-col gap-3">
      <div className="flex items-center justify-between gap-3">
        <h3 id="localapi-title" className="text-sm font-semibold">Local API server</h3>
        <span role="status" className={`max-w-[60%] truncate rounded-full px-2.5 py-0.5 text-xs ${state.cls}`} title={state.text}>{state.text}</span>
      </div>
      <Toggle
        label="Run the local API server"
        hint="An OpenAI-compatible endpoint on this computer only, so editors and scripts can use your models."
        checked={s.enabled}
        onChange={(on) => portOk && void api.invoke('localApi:set', { enabled: on, port: portNum }).then(setS)}
      />
      <div className="grid grid-cols-[6.5rem_1fr] items-center gap-x-3 gap-y-2 text-sm">
        <label htmlFor="api-port" className="text-xs text-muted">Port</label>
        <div className="flex items-center gap-2">
          <input
            id="api-port"
            inputMode="numeric"
            value={port}
            onChange={(e) => setPort(e.target.value.replace(/\D/g, '').slice(0, 5))}
            onBlur={() => portOk && portNum !== s.port && void api.invoke('localApi:set', { enabled: s.enabled, port: portNum }).then(setS)}
            aria-invalid={!portOk}
            aria-describedby="api-port-hint"
            className={`${inputClass} w-24`}
          />
          <span id="api-port-hint" className={`text-xs ${portOk ? 'text-muted' : 'text-red-400'}`}>{portOk ? 'Applies when you leave the field' : 'Use 1024–65535'}</span>
        </div>
        {s.enabled && (
          <>
            <span className="text-xs text-muted">Base URL</span>
            <div className="flex min-w-0 items-center gap-1 rounded-lg border border-border bg-surface-2 py-0.5 pl-3 pr-1 font-mono text-xs">
              <span className="min-w-0 flex-1 truncate">{base}</span>
              {copyBtn('url', base, 'Copy base URL')}
            </div>
            <span className="text-xs text-muted">Access token</span>
            <div className="flex min-w-0 items-center gap-1 rounded-lg border border-border bg-surface-2 py-0.5 pl-3 pr-1 font-mono text-xs">
              <span className="min-w-0 flex-1 truncate">{s.token.slice(0, 7)}{'•'.repeat(16)}</span>
              {copyBtn('token', s.token, 'Copy access token')}
              <button type="button" onClick={() => void api.invoke('localApi:newToken').then(setS)} aria-label="New access token" title="New access token (old one stops working)" className="shrink-0 rounded-full p-1.5 text-muted hover:bg-surface hover:text-fg">
                <RefreshCw size={14} />
              </button>
            </div>
          </>
        )}
      </div>
      <CliSection apiOn={s.enabled && s.running} onTurnOn={() => portOk && void api.invoke('localApi:set', { enabled: true, port: portNum }).then(setS)} />
      {s.enabled && (
        <div className="flex flex-col gap-1.5">
          <div className="flex items-center justify-between gap-2">
            <p className="text-xs text-muted">Model ids look like <code>provider/model</code>; <code>GET /v1/models</code> lists them. Try it:</p>
            {copyBtn('curl', example, 'Copy example request')}
          </div>
          <pre className="z-scroll overflow-x-auto rounded-lg border border-border bg-surface-2 p-3 font-mono text-[0.6875rem] leading-relaxed text-muted">{example.replace(s.token, `${s.token.slice(0, 7)}…`)}</pre>
        </div>
      )}
    </section>
  );
}

/** The `zer0` terminal agent: install the command, then use it in any project folder. */
function CliSection({ apiOn, onTurnOn }: { apiOn: boolean; onTurnOn: () => void }) {
  const [cli, setCli] = useState<{ launcher: string; installed: boolean; onPath: boolean; shadowedBy: string | null } | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  useEffect(() => void api.invoke('cli:status').then(setCli), []);
  const install = () => {
    setBusy(true);
    setError(null);
    void api
      .invoke('cli:install')
      .then((c) => {
        setCli(c);
        if (!apiOn) onTurnOn(); // zer0 talks to zer0bot through the local API: one click sets up both
      }, (err: unknown) => setError(err instanceof Error ? err.message : String(err)))
      .finally(() => setBusy(false));
  };
  return (
    <div className="flex flex-col gap-2 rounded-xl border border-border p-3">
      <div className="flex items-center justify-between gap-3">
        <div className="min-w-0">
          <p className="flex items-center gap-2 text-sm font-medium">
            <SquareTerminal size={15} className="text-accent" aria-hidden="true" /> zer0 in your terminal
          </p>
          <p className="text-xs text-muted">A coding agent that reads, edits and runs code in any project folder, with any model connected here.</p>
        </div>
        <button type="button" disabled={busy} onClick={install} className="shrink-0 rounded-full border border-border px-3 py-1.5 text-xs hover:border-accent disabled:opacity-50">
          {busy ? 'Installing…' : cli?.installed ? 'Reinstall' : 'Install the zer0 command'}
        </button>
      </div>
      {cli?.installed && (
        <p className="text-xs text-muted">
          Installed. Open a {cli.onPath ? 'new ' : ''}terminal in a project and run <code>zer0</code>, or <code>zer0 "fix the failing test"</code>.
          {!cli.onPath && <> Add <code>{cli.launcher.replace(/[\\/][^\\/]+$/, '')}</code> to your PATH first.</>}
        </p>
      )}
      {cli?.shadowedBy && (
        <p role="alert" className="rounded-lg border border-amber-400/30 bg-amber-400/10 px-2.5 py-1.5 text-xs text-amber-200">
          Another <code>zer0</code> runs instead of this one: <code className="break-all">{cli.shadowedBy}</code>. Click Reinstall to put zer0bot&apos;s first, or remove the other one
          {/[\\/]npm[\\/]/i.test(cli.shadowedBy) ? <> (for an npm package: <code>npm rm -g zer0</code>)</> : null}. Then open a new terminal.
        </p>
      )}
      {!apiOn && (
        <p className="text-xs text-muted">
          zer0 connects through the local API server.{' '}
          <button type="button" onClick={onTurnOn} className="text-accent hover:underline">
            Turn it on
          </button>
        </p>
      )}
      {error && <p role="alert" className="text-xs text-red-400">{error}</p>}
    </div>
  );
}
