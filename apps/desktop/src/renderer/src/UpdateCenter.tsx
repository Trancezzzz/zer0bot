import { useEffect, useState } from 'react';
import { CheckCircle2, Download, Loader2, RefreshCw, TriangleAlert, X } from 'lucide-react';
import type { UpdateState } from '@zer0bot/core';
import { api, useEvent } from './api';
import { Dialog } from './Dialog';
import { notesFor } from './WhatsNew';
import { Markdown } from './Markdown';

/** Release notes as formatted text (bold, bullets) in a scrollable box. */
function Notes({ text, label = 'What’s new' }: { text: string; label?: string }) {
  return (
    <section aria-label={label} className="z-scroll max-h-72 overflow-y-auto rounded-xl border border-border bg-surface-2/50 px-4 py-3">
      <h3 className="mb-1.5 text-xs font-semibold uppercase tracking-wide text-muted">{label}</h3>
      <div className="markdown text-sm leading-relaxed">
        <Markdown text={text} />
      </div>
    </section>
  );
}

const SNOOZED = 'zer0bot.updateSnoozed';
/** Notes of the update being installed, shown once after the restart. */
const JUST_UPDATED = 'zer0bot.updateNotes';

/**
 * Auto-update UI: a quiet progress toast while a new version downloads, then a dialog with the
 * release notes asking to restart. "Later" keeps a small reminder, and the update installs on the
 * next quit anyway. A manual check (Help menu / command palette) reports its result in the toast.
 */
export function UpdateCenter({ checkSignal }: { checkSignal: number }) {
  const [s, setS] = useState<UpdateState | null>(null);
  const [manual, setManual] = useState(false);
  const [hiddenError, setHiddenError] = useState<string | null>(null);
  const [snoozed, setSnoozed] = useState(() => sessionStorage.getItem(SNOOZED));
  const [installOnQuit, setInstallOnQuit] = useState(true);
  useEffect(() => void api.invoke('desktop:get').then((d) => setInstallOnQuit(d.installOnQuit)), [s?.status]);

  const [updated, setUpdated] = useState<{ version: string; notes: string | null } | null>(null);
  useEffect(
    () =>
      void api.invoke('update:state').then((v) => {
        setS(v);
        // Just restarted into the version we downloaded: say what changed.
        const saved = JSON.parse(localStorage.getItem(JUST_UPDATED) ?? 'null') as { version: string; notes: string | null } | null;
        if (v.current && saved?.version === v.current) {
          setUpdated({ ...saved, notes: notesFor(saved.version) ?? saved.notes });
          localStorage.removeItem(JUST_UPDATED);
        }
      }),
    [],
  );
  useEvent('update:state', setS);
  const check = () => {
    setManual(true);
    void api.invoke('update:check');
  };
  useEvent('menu:command', ({ command }) => command === 'checkUpdates' && check());
  // Settings' "Check for updates" bumps checkSignal: show the result toast, then ask main to check.
  const [seenSignal, setSeenSignal] = useState(checkSignal);
  if (checkSignal !== seenSignal) {
    setSeenSignal(checkSignal);
    setManual(true);
  }
  useEffect(() => {
    if (checkSignal) void api.invoke('update:check');
  }, [checkSignal]);
  // A finished manual check fades out on its own.
  useEffect(() => {
    if (!manual || !s || !['none', 'error', 'unsupported'].includes(s.status)) return;
    const t = setTimeout(() => setManual(false), 8000);
    return () => clearTimeout(t);
  }, [manual, s]);

  // Remember the notes before restarting, so the new version can say what changed.
  useEffect(() => {
    if (s?.status === 'ready' && s.version) localStorage.setItem(JUST_UPDATED, JSON.stringify({ version: s.version, notes: s.notes ?? null }));
  }, [s?.status, s?.version, s?.notes]);

  if (!s) return null;

  if (updated)
    return (
      <Dialog title={`Updated to zer0bot ${updated.version}`} onClose={() => setUpdated(null)}>
        <div className="flex flex-col gap-4">
          {updated.notes ? (
            <Notes text={updated.notes} />
          ) : (
            <p className="text-sm text-muted">You’re on the latest version.</p>
          )}
          <div className="flex justify-end">
            <button type="button" autoFocus onClick={() => setUpdated(null)} className="z-press rounded-full bg-fg px-4 py-2 text-sm font-semibold text-bg">
              Got it
            </button>
          </div>
        </div>
      </Dialog>
    );

  if (s.status === 'ready' && snoozed !== s.version) {
    const later = () => {
      sessionStorage.setItem(SNOOZED, s.version ?? '');
      setSnoozed(s.version ?? '');
    };
    return (
      <Dialog title={`zer0bot ${s.version} is ready`} onClose={later}>
        <div className="flex flex-col gap-4">
          <p className="flex items-center gap-2 text-sm">
            <span className="rounded-full bg-surface-2 px-2.5 py-0.5 font-mono text-xs text-muted">{s.current}</span>
            <span aria-hidden="true" className="text-muted">→</span>
            <span className="rounded-full bg-accent/15 px-2.5 py-0.5 font-mono text-xs text-accent">{s.version}</span>
            <span className="sr-only">Updating from {s.current} to {s.version}.</span>
          </p>
          <p className="text-sm text-muted">Restarting takes a few seconds. Your chats, bots and settings stay exactly as they are.</p>
          {s.notes && <Notes text={s.notes} />}
          <p className="text-xs text-muted">{installOnQuit ? 'Choose Later and it installs the next time you quit zer0bot.' : 'Choose Later and it waits until you restart from Settings → About.'}</p>
          <div className="flex justify-end gap-2">
            <button type="button" onClick={later} className="rounded-full px-4 py-2 text-sm text-muted hover:text-fg">
              Later
            </button>
            <button type="button" autoFocus onClick={() => void api.invoke('update:install')} className="z-press flex items-center gap-2 rounded-full bg-fg px-4 py-2 text-sm font-semibold text-bg">
              <RefreshCw size={14} aria-hidden="true" /> Restart and update
            </button>
          </div>
        </div>
      </Dialog>
    );
  }

  const toast = (icon: React.ReactNode, body: React.ReactNode, action?: React.ReactNode) => (
    <div role="status" className="z-pop-in fixed bottom-4 right-4 z-40 flex max-w-sm items-center gap-3 rounded-2xl border border-border bg-surface-2 px-4 py-2.5 text-sm shadow-xl">
      {icon}
      <div className="min-w-0 flex-1">{body}</div>
      {action}
      <button type="button" onClick={() => (setManual(false), setHiddenError(s.error ?? null))} aria-label="Dismiss" className="flex min-h-[24px] min-w-[24px] items-center justify-center rounded-full text-muted hover:text-fg">
        <X size={13} />
      </button>
    </div>
  );

  if (s.status === 'ready')
    return toast(
      <RefreshCw size={14} className="text-accent" aria-hidden="true" />,
      `zer0bot ${s.version} is ready.`,
      <button type="button" onClick={() => void api.invoke('update:install')} className="z-press rounded-full bg-fg px-3 py-1 text-xs font-semibold text-bg">
        Restart
      </button>,
    );
  if (s.status === 'downloading')
    return toast(
      <Download size={14} className="text-accent" aria-hidden="true" />,
      <>
        Downloading zer0bot {s.version}… {s.percent ?? 0}%
        <span className="mt-1.5 block h-1 overflow-hidden rounded-full bg-border" aria-hidden="true">
          <span className="block h-full rounded-full bg-accent transition-[width] duration-300" style={{ width: `${s.percent ?? 0}%` }} />
        </span>
      </>,
    );
  // A found update that failed to download or install is worth saying even without a manual check.
  if (s.status === 'error' && s.version && !manual && s.error !== hiddenError)
    return toast(
      <TriangleAlert size={14} className="text-amber-400" aria-hidden="true" />,
      <>
        zer0bot {s.version} couldn’t install automatically. <span className="text-muted">{s.error}</span>
      </>,
      <a href={`https://github.com/Trancezzzz/zer0bot/releases/tag/v${s.version}`} target="_blank" rel="noreferrer noopener" className="shrink-0 rounded-full bg-fg px-3 py-1 text-xs font-semibold text-bg">
        Download
      </a>,
    );
  if (!manual) return null;
  if (s.status === 'checking' || s.status === 'idle') return toast(<Loader2 size={14} className="animate-spin text-muted" aria-hidden="true" />, 'Checking for updates…');
  if (s.status === 'none') return toast(<CheckCircle2 size={14} className="text-accent" aria-hidden="true" />, `You’re up to date (${s.current}).`);
  if (s.status === 'unsupported') return toast(<CheckCircle2 size={14} className="text-muted" aria-hidden="true" />, s.error ?? `Updates install in packaged builds. This is a development build (${s.current}).`);
  return toast(
    <TriangleAlert size={14} className="text-amber-400" aria-hidden="true" />,
    s.error ?? 'The update check failed.',
    <button type="button" onClick={check} className="rounded-full border border-border px-3 py-1 text-xs hover:border-accent">
      Retry
    </button>,
  );
}
