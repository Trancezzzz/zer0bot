import { useEffect, useState } from 'react';
import { Fingerprint, Lock, LockOpen } from 'lucide-react';
import { api } from './api';
import { inputClass } from './Dialog';
import { Ring } from './Ring';
import { t } from './i18n';

type LockStatus = { enabled: boolean; locked: boolean; biometric: boolean };

/** Shows the lock screen until main reports unlocked; main reloads every window on unlock. */
export function LockGate({ children }: { children: React.ReactNode }) {
  const [s, setS] = useState<LockStatus | null>(null);
  useEffect(() => {
    void api.invoke('lock:status').then(setS);
  }, []);
  if (!s) return null;
  return s.locked ? <LockScreen biometric={s.biometric} /> : <>{children}</>;
}

function LockScreen({ biometric }: { biometric: boolean }) {
  const [password, setPassword] = useState('');
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const unlock = async (input: { password?: string; biometric?: boolean }) => {
    setBusy(true);
    setError(null);
    const r = await api.invoke('lock:unlock', input);
    setBusy(false);
    if (!r.ok) {
      setError(r.error ?? 'Could not unlock.');
      setPassword('');
    }
  };
  useEffect(() => {
    if (biometric) void Promise.resolve().then(() => unlock({ biometric: true }));
  }, [biometric]);

  return (
    <main className="drag flex h-full flex-col items-center justify-center gap-5 bg-bg p-6 text-fg">
      <Ring size={72} variant={busy ? 'pulse' : 'orbit'} label="zer0bot" />
      <h1 className="flex items-center gap-2 text-lg font-semibold">
        <Lock size={16} aria-hidden="true" /> {t('lock.title')}
      </h1>
      <form
        className="no-drag flex w-full max-w-xs flex-col gap-2"
        onSubmit={(e) => {
          e.preventDefault();
          if (password) void unlock({ password });
        }}
      >
        <input
          type="password"
          aria-label={t('lock.password')}
          placeholder={t('lock.password')}
          autoFocus
          value={password}
          onChange={(e) => setPassword(e.target.value)}
          aria-invalid={!!error}
          aria-describedby={error ? 'lock-error' : undefined}
          className={inputClass}
        />
        <button type="submit" disabled={!password || busy} className="z-press flex items-center justify-center gap-2 rounded-xl bg-fg px-3 py-2 text-sm font-semibold text-bg disabled:opacity-50">
          <LockOpen size={14} aria-hidden="true" /> {t('lock.unlock')}
        </button>
        {biometric && (
          <button type="button" onClick={() => void unlock({ biometric: true })} className="flex items-center justify-center gap-2 rounded-xl border border-border px-3 py-2 text-sm hover:border-accent">
            <Fingerprint size={14} aria-hidden="true" /> {t('lock.touchId')}
          </button>
        )}
        <p id="lock-error" role="alert" className="min-h-5 text-center text-sm text-red-400">
          {error}
        </p>
      </form>
    </main>
  );
}

/** Settings → General: set, change or remove the lock password. */
export function LockSettings() {
  const [enabled, setEnabled] = useState<boolean | null>(null);
  const [current, setCurrent] = useState('');
  const [next, setNext] = useState('');
  const [note, setNote] = useState<{ ok: boolean; text: string } | null>(null);
  const load = () => void api.invoke('lock:status').then((s) => setEnabled(s.enabled));
  useEffect(load, []);
  if (enabled === null) return null;

  const save = async (password: string | null) => {
    const r = await api.invoke('lock:set', { password, ...(enabled && { current }) });
    setNote(r.ok ? { ok: true, text: password === null ? 'App lock turned off.' : 'Password saved. zer0bot asks for it on launch.' } : { ok: false, text: r.error ?? 'Could not save.' });
    if (r.ok) {
      setCurrent('');
      setNext('');
      load();
    }
  };

  return (
    <section className="flex flex-col gap-2">
      <h3 className="text-sm font-semibold">App lock</h3>
      <p className="text-xs text-muted">
        Ask for a password when zer0bot starts{navigator.userAgent.includes('Mac') ? ' (or Touch ID)' : ''}. Lock any time with Ctrl/⌘+Shift+L. A forgotten password can’t be recovered.
      </p>
      <div className="flex flex-wrap items-center gap-2">
        {enabled && (
          <input type="password" aria-label="Current lock password" placeholder="Current password" value={current} onChange={(e) => setCurrent(e.target.value)} className={`${inputClass} w-48`} autoComplete="current-password" />
        )}
        <input type="password" aria-label="New lock password" placeholder={enabled ? 'New password' : 'Password (4+ characters)'} value={next} onChange={(e) => setNext(e.target.value)} className={`${inputClass} w-48`} autoComplete="new-password" />
        <button type="button" disabled={next.length < 4 || (enabled && !current)} onClick={() => void save(next)} className="z-press rounded-full border border-border bg-surface-2 px-3 py-1.5 text-sm hover:border-accent disabled:opacity-50">
          {enabled ? 'Change' : 'Turn on'}
        </button>
        {enabled && (
          <button type="button" disabled={!current} onClick={() => void save(null)} className="rounded-full px-3 py-1.5 text-sm text-muted hover:text-fg disabled:opacity-50">
            Turn off
          </button>
        )}
      </div>
      {note && (
        <p role="status" className={`text-xs ${note.ok ? 'text-muted' : 'text-red-400'}`}>
          {note.text}
        </p>
      )}
    </section>
  );
}
