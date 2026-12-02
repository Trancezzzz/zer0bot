import { useEffect, useState } from 'react';
import { Check, ClipboardCopy, FolderOpen, HardDrive, Lock } from 'lucide-react';
import { TAGLINE } from '@zer0bot/core';
import { api } from './api';
import { Dialog } from './Dialog';
import { Ring } from './Ring';

const isMac = navigator.userAgent.includes('Mac');
const mod = isMac ? '⌘' : 'Ctrl';

const SHORTCUTS: [string, [string, string][]][] = [
  [
    'Chats',
    [
      [`${mod} N`, 'New chat'],
      [`${mod} Shift P`, 'New private chat'],
      [`${mod} K`, 'Search bots and chats'],
      [`${mod} /`, 'Choose model'],
      [`${mod} Shift C`, 'Compare models'],
      [`${mod} Shift P`, 'Prompt library'],
      [`${mod} Shift B`, 'New bot'],
      ['Esc', 'Stop the reply'],
      ['↑', 'Edit your last message (empty box)'],
    ],
  ],
  [
    'Message box',
    [
      ['Enter', 'Send'],
      ['Shift Enter', 'New line'],
      ['/', 'Commands'],
      ['@', 'Ask another bot'],
    ],
  ],
  [
    'App',
    [
      [`${mod} B`, 'Show / hide sidebar'],
      [`${mod} ,`, 'Settings'],
      [`${mod} =  /  ${mod} -`, 'Zoom in / out'],
      [`${mod} 0`, 'Actual size'],
      ['F1', 'This list'],
      ['Alt Space', 'Quick Ask from anywhere (changeable)'],
    ],
  ],
];

export function ShortcutsDialog({ onClose }: { onClose: () => void }) {
  return (
    <Dialog title="Keyboard shortcuts" onClose={onClose} wide>
      <div className="grid gap-6 sm:grid-cols-2">
        {SHORTCUTS.map(([group, rows]) => (
          <section key={group} className="flex flex-col gap-2">
            <h3 className="text-xs font-medium uppercase tracking-wide text-muted">{group}</h3>
            <dl className="flex flex-col gap-1.5">
              {rows.map(([keys, what]) => (
                <div key={what} className="flex items-center justify-between gap-3 text-sm">
                  <dt className="text-muted">{what}</dt>
                  <dd className="flex shrink-0 gap-1">
                    {keys.split(' ').filter(Boolean).map((k, i) => (
                      <kbd key={i} className="min-w-6 rounded-md border border-border bg-surface-2 px-1.5 py-0.5 text-center font-mono text-xs shadow-[inset_0_-1px_0_var(--z-border)]">
                        {k}
                      </kbd>
                    ))}
                  </dd>
                </div>
              ))}
            </dl>
          </section>
        ))}
      </div>
    </Dialog>
  );
}

export function AboutDialog({ onClose }: { onClose: () => void }) {
  const [info, setInfo] = useState<{ version: string; platform: string } | null>(null);
  useEffect(() => {
    void api.invoke('app:info').then(setInfo);
  }, []);
  return (
    <Dialog title="About zer0bot" onClose={onClose}>
      <div className="flex flex-col items-center gap-3 py-2 text-center">
        <Ring size={72} variant="draw" />
        <h3 className="text-2xl font-semibold tracking-tight">
          zer<span className="text-accent">0</span>bot
        </h3>
        <p className="text-sm text-muted">{TAGLINE}</p>
        <p className="text-xs tabular-nums text-muted">{info ? `Version ${info.version} · ${info.platform}` : ' '}</p>
        <ul className="mt-2 flex w-full flex-col gap-2 text-left text-sm">
          <li className="flex items-start gap-2.5 rounded-xl bg-surface-2/50 p-3">
            <HardDrive size={15} className="mt-0.5 shrink-0 text-accent" aria-hidden="true" />
            <span>Your chats, bots, files and settings live in a local database on this computer.</span>
          </li>
          <li className="flex items-start gap-2.5 rounded-xl bg-surface-2/50 p-3">
            <Lock size={15} className="mt-0.5 shrink-0 text-accent" aria-hidden="true" />
            <span>API keys are encrypted with your operating system’s keychain and only ever sent to that provider.</span>
          </li>
        </ul>
        <div className="mt-1 flex items-center gap-4">
          <button type="button" onClick={() => void api.invoke('app:openDataFolder')} className="flex items-center gap-1.5 text-xs text-muted hover:text-fg">
            <FolderOpen size={13} aria-hidden="true" /> Open data folder
          </button>
          <CopyDiagnostics />
        </div>
      </div>
    </Dialog>
  );
}

/** Copies a redacted bug-report summary (no keys, no chat content). */
function CopyDiagnostics() {
  const [copied, setCopied] = useState(false);
  return (
    <button
      type="button"
      onClick={() =>
        void api.invoke('app:diagnostics').then(async (text) => {
          await navigator.clipboard.writeText(text);
          setCopied(true);
          setTimeout(() => setCopied(false), 1500);
        })
      }
      className="flex items-center gap-1.5 text-xs text-muted hover:text-fg"
    >
      {copied ? <Check size={13} aria-hidden="true" /> : <ClipboardCopy size={13} aria-hidden="true" />} {copied ? 'Copied' : 'Copy diagnostics'}
    </button>
  );
}
