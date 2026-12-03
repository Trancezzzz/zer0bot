import { useEffect, useState } from 'react';
import { Check, ClipboardCopy, Loader2, RefreshCw, Sparkles } from 'lucide-react';
import type { UpdateState } from '@zer0bot/core';
import { api, useEvent } from './api';
import { Toggle } from './Dialog';
import { WhatsNew } from './WhatsNew';

const btn = 'flex items-center gap-1.5 rounded-full border border-border px-3 py-1.5 text-xs hover:border-accent disabled:opacity-50';

/** Settings → General → About: version, updates, release notes and diagnostics. */
export function AboutSettings() {
  const [info, setInfo] = useState<{ version: string; platform: string } | null>(null);
  const [update, setUpdate] = useState<UpdateState | null>(null);
  const [notes, setNotes] = useState(false);
  const [copied, setCopied] = useState(false);
  const [crashReports, setCrashReports] = useState(false);
  useEffect(() => {
    void api.invoke('app:info').then(setInfo);
    void api.invoke('settings:get', { key: 'crashReports' }).then((v) => setCrashReports(v === true));
    void api.invoke('update:state').then(setUpdate);
  }, []);
  useEvent('update:state', setUpdate);

  const status = (() => {
    switch (update?.status) {
      case 'checking': return 'Checking for updates…';
      case 'downloading': return `Downloading ${update.version}… ${update.percent ?? 0}%`;
      case 'ready': return `${update.version} is ready: restart to update.`;
      case 'none': return 'You’re up to date.';
      case 'error': return update.error ?? 'The last update check failed.';
      case 'unsupported': return update.error ?? 'Development build: updates install in packaged builds.';
      default: return null;
    }
  })();
  const os = { win32: 'Windows', darwin: 'macOS', linux: 'Linux' }[info?.platform ?? ''] ?? info?.platform;

  return (
    <section aria-labelledby="about-title" className="flex flex-col gap-3">
      <h3 id="about-title" className="text-sm font-semibold">About</h3>
      <p className="text-sm">
        zer0bot <span className="font-mono">{info?.version ?? '…'}</span> <span className="text-muted">on {os}</span>
      </p>
      {status && <p role="status" className="text-xs text-muted">{status}</p>}
      <div className="flex flex-wrap gap-2">
        {update?.status === 'ready' ? (
          <button type="button" onClick={() => void api.invoke('update:install')} className={btn}>
            <RefreshCw size={13} aria-hidden="true" /> Restart and update
          </button>
        ) : (
          <button type="button" disabled={update?.status === 'checking' || update?.status === 'downloading'} onClick={() => void api.invoke('update:check')} className={btn}>
            {update?.status === 'checking' ? <Loader2 size={13} className="animate-spin" aria-hidden="true" /> : <RefreshCw size={13} aria-hidden="true" />} Check for updates
          </button>
        )}
        <button type="button" onClick={() => setNotes(true)} className={btn}>
          <Sparkles size={13} aria-hidden="true" /> What’s new
        </button>
        <button
          type="button"
          onClick={() =>
            void api.invoke('app:diagnostics').then(async (text) => {
              await navigator.clipboard.writeText(text);
              setCopied(true);
              setTimeout(() => setCopied(false), 2000);
            })
          }
          title="System details for a bug report. Keys and chat content are removed."
          className={btn}
        >
          {copied ? <Check size={13} aria-hidden="true" /> : <ClipboardCopy size={13} aria-hidden="true" />} {copied ? 'Copied' : 'Copy diagnostics'}
        </button>
      </div>
      <Toggle
        label="Offer to report crashes"
        hint="After zer0bot closes unexpectedly, it asks whether to open a prefilled GitHub issue. You see it before anything is sent; it never includes chats or keys."
        checked={crashReports}
        onChange={(v) => {
          setCrashReports(v);
          void api.invoke('settings:set', { key: 'crashReports', value: v });
        }}
      />
      {notes && <WhatsNew onClose={() => setNotes(false)} />}
    </section>
  );
}
