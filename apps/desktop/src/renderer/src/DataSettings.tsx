import { useState } from 'react';
import { ArchiveRestore, DatabaseBackup, FileUp, FolderOpen, KeyRound, Loader2 } from 'lucide-react';
import type { BotSummary } from '@zer0bot/core';
import { api } from './api';
import { cleanError } from './ChatPane';
import { inputClass } from './Dialog';

type Busy = null | 'import' | 'backup' | 'restore';

/** Settings → Data: import chats, full backup / restore, data folder. */
export function DataSettings({ bot, onImported }: { bot: BotSummary | null; onImported: () => void }) {
  const [busy, setBusy] = useState<Busy>(null);
  const [note, setNote] = useState<{ ok: boolean; text: string } | null>(null);
  const [withKeys, setWithKeys] = useState(false);
  const [password, setPassword] = useState('');
  const [restorePassword, setRestorePassword] = useState('');

  const run = async (kind: Exclude<Busy, null>, fn: () => Promise<string | null>) => {
    setBusy(kind);
    setNote(null);
    try {
      const text = await fn();
      if (text) setNote({ ok: true, text });
    } catch (err) {
      setNote({ ok: false, text: cleanError(err) });
    } finally {
      setBusy(null);
    }
  };

  const spin = (k: Busy, Icon: typeof FileUp) => (busy === k ? <Loader2 size={14} className="animate-spin" aria-hidden="true" /> : <Icon size={14} aria-hidden="true" />);
  const btn = 'z-press flex w-fit items-center gap-2 rounded-full border border-border bg-surface-2 px-3 py-1.5 text-sm hover:border-accent disabled:opacity-50';

  return (
    <div className="flex flex-col gap-6">
      <section className="flex flex-col gap-2">
        <h3 className="text-sm font-semibold">Import chats</h3>
        <p className="text-xs text-muted">
          Opens <code>.zer0bot</code> archives, zer0bot JSON, or the <code>conversations.json</code> from a ChatGPT or Claude data export. Chats are added to {bot ? <strong>{bot.name}</strong> : 'the current bot'}.
        </p>
        <button
          type="button"
          disabled={!bot || busy !== null}
          className={btn}
          onClick={() =>
            void run('import', async () => {
              const r = await api.invoke('data:importChats', { botId: bot!.id });
              if (!r) return null;
              onImported();
              return `Imported ${r.conversationIds.length} chat${r.conversationIds.length === 1 ? '' : 's'}.`;
            })
          }
        >
          {spin('import', FileUp)} Import…
        </button>
        <p className="text-xs text-muted">To export a chat, type <code>/export</code> in the composer.</p>
      </section>

      <section className="flex flex-col gap-2">
        <h3 className="text-sm font-semibold">Back up everything</h3>
        <p className="text-xs text-muted">Bots, chats, attachments, prompts, memories and settings in one file. Downloaded models aren't included.</p>
        <label className="flex items-center gap-2 text-sm">
          <input type="checkbox" checked={withKeys} onChange={(e) => setWithKeys(e.target.checked)} className="accent-[var(--color-accent)]" />
          Include API keys (encrypts the backup with a password)
        </label>
        {withKeys && (
          <input
            type="password"
            aria-label="Backup password"
            placeholder="Password, at least 8 characters"
            value={password}
            onChange={(e) => setPassword(e.target.value)}
            className={`${inputClass} max-w-sm`}
            autoComplete="new-password"
          />
        )}
        <button
          type="button"
          disabled={busy !== null || (withKeys && password.length < 8)}
          className={btn}
          onClick={() =>
            void run('backup', async () => {
              const r = await api.invoke('data:backup', withKeys ? { password } : {});
              return r.saved ? (withKeys ? 'Encrypted backup saved. Keep the password safe: it can’t be recovered.' : 'Backup saved (without API keys).') : null;
            })
          }
        >
          {spin('backup', DatabaseBackup)} Save backup…
        </button>
      </section>

      <section className="flex flex-col gap-2">
        <h3 className="text-sm font-semibold">Restore</h3>
        <p className="text-xs text-muted">Replaces everything here with the backup, then restarts zer0bot.</p>
        <div className="relative max-w-sm">
          <KeyRound size={14} className="pointer-events-none absolute left-3 top-1/2 -translate-y-1/2 text-muted" aria-hidden="true" />
          <input
            type="password"
            aria-label="Restore password"
            placeholder="Password (only for encrypted backups)"
            value={restorePassword}
            onChange={(e) => setRestorePassword(e.target.value)}
            className={`${inputClass} pl-8`}
            autoComplete="current-password"
          />
        </div>
        <button
          type="button"
          disabled={busy !== null}
          className={btn}
          onClick={() =>
            void run('restore', async () => {
              const r = await api.invoke('data:restore', restorePassword ? { password: restorePassword } : {});
              return r.restarting ? 'Restoring… zer0bot will restart.' : null;
            })
          }
        >
          {spin('restore', ArchiveRestore)} Restore from backup…
        </button>
      </section>

      {note && (
        <p role="status" className={`text-sm ${note.ok ? 'text-fg' : 'text-red-400'}`}>
          {note.text}
        </p>
      )}

      <button type="button" onClick={() => void api.invoke('app:openDataFolder')} className="flex w-fit items-center gap-2 text-xs text-muted hover:text-fg">
        <FolderOpen size={13} aria-hidden="true" /> Open data folder
      </button>
    </div>
  );
}
