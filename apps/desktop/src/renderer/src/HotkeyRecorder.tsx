import { useEffect, useState } from 'react';
import { Keyboard } from 'lucide-react';
import { api } from './api';

const isMac = navigator.userAgent.includes('Mac');

/** Converts a keydown into an Electron accelerator ("Alt+Space", "CommandOrControl+Shift+K"), or null. */
export function toAccelerator(e: Pick<KeyboardEvent, 'key' | 'code' | 'ctrlKey' | 'altKey' | 'shiftKey' | 'metaKey'>): string | null {
  const mods: string[] = [];
  if (e.ctrlKey) mods.push(isMac ? 'Control' : 'CommandOrControl');
  if (e.metaKey) mods.push(isMac ? 'CommandOrControl' : 'Super');
  if (e.altKey) mods.push('Alt');
  if (e.shiftKey) mods.push('Shift');
  let key: string | null;
  if (/^Key[A-Z]$/.test(e.code)) key = e.code.slice(3);
  else if (/^Digit\d$/.test(e.code)) key = e.code.slice(5);
  else if (/^F([1-9]|1\d|2[0-4])$/.test(e.code)) key = e.code;
  else {
    const named: Record<string, string> = {
      Space: 'Space', Enter: 'Enter', Tab: 'Tab', Backquote: '`', Slash: '/', Backslash: '\\', Period: '.', Comma: ',',
      Semicolon: ';', Quote: "'", BracketLeft: '[', BracketRight: ']', Minus: '-', Equal: '=',
      ArrowUp: 'Up', ArrowDown: 'Down', ArrowLeft: 'Left', ArrowRight: 'Right',
    };
    key = named[e.code] ?? null;
  }
  if (!key) return null;
  // A global shortcut without a modifier would steal normal typing (F-keys excepted).
  if (!mods.length && !/^F\d+$/.test(key)) return null;
  return [...mods, key].join('+');
}

const pretty = (acc: string) => acc.replace('CommandOrControl', isMac ? '⌘' : 'Ctrl').replace('Alt', isMac ? '⌥' : 'Alt').replace(/\+/g, ' + ');

export function HotkeyRecorder({ value, onChange }: { value: string; onChange: (acc: string) => void }) {
  const [recording, setRecording] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    if (!recording) return;
    const onKey = (e: KeyboardEvent) => {
      e.preventDefault();
      e.stopPropagation();
      if (e.key === 'Escape') return setRecording(false);
      if (['Control', 'Alt', 'Shift', 'Meta'].includes(e.key)) return; // wait for the real key
      const acc = toAccelerator(e);
      if (!acc) return setError('Use at least one modifier (Ctrl, Alt, Shift) plus a key.');
      setRecording(false);
      void api.invoke('desktop:setHotkey', { accelerator: acc }).then(({ ok }) => {
        if (ok) {
          setError(null);
          onChange(acc);
        } else setError(`${pretty(acc)} is taken by another app or the system. Try another combination.`);
      });
    };
    window.addEventListener('keydown', onKey, true);
    return () => window.removeEventListener('keydown', onKey, true);
  }, [recording, onChange]);

  return (
    <div className="flex flex-col gap-1.5">
      <button
        type="button"
        onClick={() => {
          setError(null);
          setRecording((r) => !r);
        }}
        aria-live="polite"
        className={`flex w-fit items-center gap-2 rounded-xl border px-3 py-2 font-mono text-sm transition-all duration-200 ${
          recording ? 'border-accent text-accent shadow-[0_0_0_4px_color-mix(in_oklab,var(--z-accent)_12%,transparent)]' : 'border-border hover:bg-surface-2'
        }`}
      >
        <Keyboard size={15} aria-hidden="true" />
        {recording ? 'Press a key combination…' : pretty(value)}
      </button>
      {error && (
        <p role="alert" className="text-xs text-red-400">
          {error}
        </p>
      )}
    </div>
  );
}
