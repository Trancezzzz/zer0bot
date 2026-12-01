import { useEffect, useState } from 'react';
import { CloudOff, KeyRound, Loader2, LogOut, Mail, RefreshCw, ShieldCheck } from 'lucide-react';
import type { AccountStatus } from '@zer0bot/core';
import { api, useEvent } from './api';
import { cleanError } from './ChatPane';
import { inputClass } from './Dialog';

const btn = 'z-press flex items-center justify-center gap-2 rounded-xl border border-border bg-surface-2 px-3 py-2 text-sm hover:border-accent disabled:opacity-50';

/** Settings → Account: optional sign-in and end-to-end encrypted sync between your devices. */
export function AccountSettings() {
  const [s, setS] = useState<AccountStatus | null>(null);
  const [email, setEmail] = useState('');
  const [sent, setSent] = useState(false);
  const [pass, setPass] = useState('');
  const [pass2, setPass2] = useState('');
  const [hasKey, setHasKey] = useState<boolean | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    void api.invoke('account:status').then(setS);
  }, []);
  useEvent('account:changed', setS);
  const signedIn = !!s?.user;
  useEffect(() => {
    if (signedIn && s?.sync === 'needs-passphrase') void api.invoke('account:hasRemoteKey').then(setHasKey);
  }, [signedIn, s?.sync]);

  const run = async (fn: () => Promise<unknown>) => {
    setBusy(true);
    setError(null);
    try {
      await fn();
    } catch (err) {
      setError(cleanError(err));
    } finally {
      setBusy(false);
    }
  };

  if (!s) return null;
  if (!s.configured)
    return (
      <p className="flex items-center gap-2 text-sm text-muted">
        <CloudOff size={15} aria-hidden="true" /> Accounts aren’t available in this build. Everything stays on this computer.
      </p>
    );

  return (
    <div className="flex max-w-md flex-col gap-6">
      <p className="text-xs text-muted">
        Optional. Sign in to sync your bots, chats, projects, prompts and memories between your computers. Everything is encrypted on this device with your sync passphrase before
        it’s uploaded, so the server can’t read it. API keys and downloaded models never sync.
      </p>

      {!signedIn ? (
        <section className="flex flex-col gap-3" aria-label="Sign in">
          {s.socialSignIn.map((p) => (
            <button key={p} type="button" disabled={busy} onClick={() => void run(() => api.invoke('account:signInProvider', { provider: p }))} className={btn}>
              Continue with {p === 'google' ? 'Google' : 'GitHub'}
            </button>
          ))}
          {s.socialSignIn.length > 0 && (
            <div className="flex items-center gap-3 text-xs text-muted">
              <span className="h-px flex-1 bg-border" /> or <span className="h-px flex-1 bg-border" />
            </div>
          )}
          <form
            className="flex gap-2"
            onSubmit={(e) => {
              e.preventDefault();
              void run(async () => {
                await api.invoke('account:signInEmail', { email });
                setSent(true);
              });
            }}
          >
            <input type="email" required value={email} onChange={(e) => setEmail(e.target.value)} placeholder="you@example.com" aria-label="Email" autoComplete="email" className={inputClass} />
            <button type="submit" disabled={busy || !email} className={`${btn} shrink-0`}>
              <Mail size={14} aria-hidden="true" /> Email me a link
            </button>
          </form>
          {sent && <p role="status" className="text-xs text-muted">Check your inbox and open the link on this computer; it brings you back to zer0bot signed in.</p>}
          {s.socialSignIn.length > 0 && <p className="text-xs text-muted">{s.socialSignIn.length > 1 ? 'Google and GitHub open' : 'It opens'} in your browser and return{s.socialSignIn.length > 1 ? '' : 's'} here.</p>}
        </section>
      ) : (
        <section className="flex flex-col gap-3" aria-label="Your account">
          <div className="flex items-center gap-2 text-sm">
            <ShieldCheck size={15} className="text-accent" aria-hidden="true" />
            <span className="min-w-0 flex-1 truncate">
              Signed in as <strong>{s.user!.email ?? 'your account'}</strong> <span className="text-muted">({s.user!.provider})</span>
            </span>
            <button type="button" onClick={() => void run(() => api.invoke('account:signOut'))} className="flex items-center gap-1.5 rounded-full px-2.5 py-1 text-xs text-muted hover:text-fg">
              <LogOut size={13} aria-hidden="true" /> Sign out
            </button>
          </div>

          {s.sync === 'needs-passphrase' ? (
            <form
              className="flex flex-col gap-2 rounded-xl border border-border p-3"
              onSubmit={(e) => {
                e.preventDefault();
                void run(() => api.invoke('account:setPassphrase', { passphrase: pass }));
              }}
            >
              <p className="flex items-center gap-1.5 text-sm font-medium">
                <KeyRound size={14} aria-hidden="true" /> {hasKey ? 'Enter your sync passphrase' : 'Choose a sync passphrase'}
              </p>
              <p className="text-xs text-muted">
                {hasKey
                  ? 'The one you chose on your other computer. It unlocks your synced data on this one.'
                  : 'It encrypts everything you sync. You’ll need it on your other computers. It can’t be recovered: if you lose it, synced data can’t be decrypted.'}
              </p>
              <input type="password" minLength={8} required value={pass} onChange={(e) => setPass(e.target.value)} placeholder="At least 8 characters" aria-label="Sync passphrase" autoComplete={hasKey ? 'current-password' : 'new-password'} className={inputClass} />
              {hasKey === false && (
                <input type="password" required value={pass2} onChange={(e) => setPass2(e.target.value)} placeholder="Type it again" aria-label="Confirm sync passphrase" autoComplete="new-password" className={inputClass} />
              )}
              <button type="submit" disabled={busy || pass.length < 8 || (hasKey === false && pass !== pass2)} className={btn}>
                {busy && <Loader2 size={14} className="animate-spin" aria-hidden="true" />} {hasKey ? 'Unlock sync' : 'Turn on sync'}
              </button>
            </form>
          ) : (
            <div className="flex items-center gap-3 rounded-xl border border-border p-3 text-sm">
              {s.sync === 'syncing' ? <Loader2 size={15} className="animate-spin text-accent" aria-hidden="true" /> : <RefreshCw size={15} className="text-accent" aria-hidden="true" />}
              <span role="status" className="min-w-0 flex-1">
                {s.sync === 'syncing' ? 'Syncing…' : s.lastSync ? `Synced ${new Date(s.lastSync).toLocaleString([], { dateStyle: 'medium', timeStyle: 'short' })}` : 'Sync is on.'}
                {s.pending > 0 && s.sync !== 'syncing' && <span className="block text-xs text-muted">{s.pending} change{s.pending === 1 ? '' : 's'} waiting to upload</span>}
              </span>
              <button type="button" disabled={s.sync === 'syncing'} onClick={() => void run(() => api.invoke('account:syncNow'))} className="rounded-full border border-border px-3 py-1 text-xs hover:border-accent disabled:opacity-50">
                Sync now
              </button>
            </div>
          )}
        </section>
      )}

      {(error ?? s.message) && <p role="alert" className="text-sm text-red-400">{error ?? s.message}</p>}
    </div>
  );
}
