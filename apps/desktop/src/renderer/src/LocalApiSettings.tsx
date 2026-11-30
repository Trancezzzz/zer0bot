import { useEffect, useState } from 'react';
import { Check, Copy, RefreshCw } from 'lucide-react';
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
  const copy = (key: string, text: string) => {
    void navigator.clipboard.writeText(text);
    setCopied(key);
    setTimeout(() => setCopied((c) => (c === key ? null : c)), 1500);
  };
  const copyBtn = (k: string, text: string, label: string) => (
    <button type="button" onClick={() => copy(k, text)} aria-label={label} title={label} className="rounded-full p-1.5 text-muted hover:bg-surface-2 hover:text-fg">
      {copied === k ? <Check size={14} className="text-accent" /> : <Copy size={14} />}
    </button>
  );

  return (
    <section className="flex flex-col gap-3">
      <h3 className="text-sm font-semibold">Local API server</h3>
      <Toggle
        label="Run the local API server"
        hint="An OpenAI-compatible endpoint on this computer only, so editors and scripts can use your models."
        checked={s.enabled}
        onChange={(on) => portOk && void api.invoke('localApi:set', { enabled: on, port: portNum }).then(setS)}
      />
      <div className="flex items-center gap-2 text-sm">
        <label htmlFor="api-port" className="text-xs text-muted">Port</label>
        <input
          id="api-port"
          inputMode="numeric"
          value={port}
          onChange={(e) => setPort(e.target.value.replace(/\D/g, '').slice(0, 5))}
          onBlur={() => portOk && portNum !== s.port && void api.invoke('localApi:set', { enabled: s.enabled, port: portNum }).then(setS)}
          aria-invalid={!portOk}
          className={`${inputClass} w-24`}
        />
        <span role="status" className={`text-xs ${s.error ? 'text-red-400' : 'text-muted'}`}>
          {s.error ?? (s.running ? 'Running' : 'Off')}
        </span>
      </div>
      {s.enabled && (
        <div className="flex flex-col gap-1.5 rounded-xl border border-border bg-surface-2 p-3 font-mono text-xs">
          <div className="flex items-center justify-between gap-2">
            <span className="truncate">{base}</span>
            {copyBtn('url', base, 'Copy base URL')}
          </div>
          <div className="flex items-center justify-between gap-2">
            <span className="truncate">{s.token.slice(0, 7)}{'•'.repeat(16)}</span>
            <span className="flex">
              {copyBtn('token', s.token, 'Copy access token')}
              <button type="button" onClick={() => void api.invoke('localApi:newToken').then(setS)} aria-label="New access token" title="New access token (old one stops working)" className="rounded-full p-1.5 text-muted hover:bg-surface-2 hover:text-fg">
                <RefreshCw size={14} />
              </button>
            </span>
          </div>
          <p className="font-sans text-muted">Model ids look like <code>provider/model</code>; <code>GET /v1/models</code> lists them.</p>
        </div>
      )}
    </section>
  );
}
