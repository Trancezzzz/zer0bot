import { createClient, type SupabaseClient } from '@supabase/supabase-js';
import type { AccountStatus } from '@zer0bot/core';
import type { Db } from './db';
import type { SecretStore } from './secrets';
import { createSync, newKeyMaterial, unlock, type KnowledgeRecord, type RemoteRecord, type SyncRemote } from './sync';

/** Where sign-in links return. Must be listed in Supabase → Auth → URL configuration → Redirect URLs. */
export const AUTH_REDIRECT = 'zer0bot://auth/callback';
const AUTO_SYNC_MS = 3 * 60_000;

/**
 * Optional zer0bot account: sign in (email link, Google, GitHub) and end-to-end encrypted sync of
 * bots, chats, projects, prompts and memories. API keys never sync. The session and the device's
 * sync key are stored encrypted by the OS (safeStorage), like provider keys.
 */
export function createAccount(opts: {
  url: string | null;
  publishableKey: string | null;
  db: Db;
  secrets: SecretStore;
  getSetting: (k: string) => unknown;
  setSetting: (k: string, v: unknown) => void;
  openExternal: (url: string) => void;
  onChange: (s: AccountStatus) => void;
  onKnowledge?: (id: string, data: KnowledgeRecord | null) => void;
}) {
  const { secrets } = opts;
  const configured = !!(opts.url && opts.publishableKey);
  let message: string | null = null;
  let syncing = false;
  let timer: NodeJS.Timeout | null = null;

  const client: SupabaseClient | null = configured
    ? createClient(opts.url!, opts.publishableKey!, {
        auth: {
          flowType: 'pkce',
          persistSession: true,
          autoRefreshToken: true,
          detectSessionInUrl: false,
          // Session tokens are credentials: OS-encrypted, never in plain settings or backups.
          storage: {
            getItem: (k) => secrets.get(`auth:${k}`),
            setItem: (k, v) => void secrets.set(`auth:${k}`, v),
            removeItem: (k) => secrets.delete(`auth:${k}`),
          },
        },
      })
    : null;

  const remote: SyncRemote = {
    async push(records: RemoteRecord[]) {
      const { error } = await client!
        .from('sync_records')
        .upsert(records.map((r) => ({ kind: r.kind, id: r.id, updated_at: r.updatedAt, deleted: r.deleted, ciphertext: r.ciphertext })), { onConflict: 'user_id,kind,id' });
      if (error) throw new Error(`Sync upload failed: ${error.message}`);
    },
    async pull(cursor) {
      const { data, error } = await client!
        .from('sync_records')
        .select('kind, id, updated_at, deleted, ciphertext, version')
        .gt('version', Number(cursor ?? 0))
        .order('version')
        .limit(500);
      if (error) throw new Error(`Sync download failed: ${error.message}`);
      const rows = data as { kind: RemoteRecord['kind']; id: string; updated_at: number; deleted: boolean; ciphertext: string | null; version: number }[];
      return {
        records: rows.map((r) => ({ kind: r.kind, id: r.id, updatedAt: Number(r.updated_at), deleted: r.deleted, ciphertext: r.ciphertext })),
        cursor: rows.length ? String(rows.at(-1)!.version) : cursor,
      };
    },
  };
  const sync = createSync(opts.db, remote, {
    cursor: () => (opts.getSetting('syncCursor') as string | null) ?? null,
    setCursor: (c) => opts.setSetting('syncCursor', c),
  }, opts.onKnowledge);

  const deviceKey = () => {
    const k = secrets.get('sync:key');
    return k ? Buffer.from(k, 'base64') : null;
  };

  // Which social sign-ins the server has turned on (public endpoint). Retried on failure, e.g. offline.
  let social: Promise<AccountStatus['socialSignIn']> | null = null;
  let socialAt = 0;
  const socialSignIn = () => {
    if (Date.now() - socialAt > 60_000) social = null; // re-check, so providers enabled meanwhile show up
    socialAt = social ? socialAt : Date.now();
    return (social ??= fetch(`${opts.url}/auth/v1/settings`, { headers: { apikey: opts.publishableKey ?? '' }, signal: AbortSignal.timeout(5000) })
      .then((r) => r.json() as Promise<{ external?: Record<string, boolean> }>)
      .then((d) => (['google', 'github'] as const).filter((p) => d.external?.[p]))
      .catch(() => ((social = null), []))) as Promise<AccountStatus['socialSignIn']>;
  };

  async function status(): Promise<AccountStatus> {
    if (!client) return { configured: false, user: null, sync: 'off', lastSync: null, pending: 0, message: null, socialSignIn: [] };
    const { data } = await client.auth.getSession();
    const user = data.session?.user ?? null;
    return {
      configured: true,
      user: user ? { email: user.email ?? null, provider: (user.app_metadata['provider'] as string | undefined) ?? 'email' } : null,
      sync: !user ? 'off' : syncing ? 'syncing' : deviceKey() ? 'on' : 'needs-passphrase',
      lastSync: (opts.getSetting('lastSync') as number | null) ?? null,
      pending: sync.pending(),
      message,
      socialSignIn: user ? [] : await socialSignIn(),
    };
  }
  const emit = async () => opts.onChange(await status());
  const fail = async (err: unknown) => {
    message = err instanceof Error ? err.message : String(err);
    await emit();
    throw err instanceof Error ? err : new Error(message);
  };

  async function syncNow() {
    const key = deviceKey();
    if (!client || !key || syncing) return;
    syncing = true;
    message = null;
    await emit();
    try {
      await sync.sync(key);
      opts.setSetting('lastSync', Date.now());
    } catch (err) {
      message = err instanceof Error ? err.message : String(err);
    } finally {
      syncing = false;
      await emit();
    }
  }

  function startAutoSync() {
    if (timer) return;
    timer = setInterval(() => void syncNow(), AUTO_SYNC_MS);
    timer.unref();
  }

  return {
    status,
    syncNow,

    /** Called once at startup: resume syncing if this device is signed in and unlocked. */
    async start() {
      if (!client || !deviceKey()) return;
      const { data } = await client.auth.getSession();
      if (!data.session) return;
      startAutoSync();
      void syncNow();
    },

    /** Emails a one-click sign-in link that opens zer0bot. */
    async signInWithEmail(email: string) {
      if (!client) throw new Error('Accounts aren’t set up in this build.');
      message = null;
      const { error } = await client.auth.signInWithOtp({ email, options: { emailRedirectTo: AUTH_REDIRECT } });
      if (error) await fail(new Error(error.message));
    },

    /** Opens the provider's sign-in page in the system browser; it returns via zer0bot://auth/callback. */
    async signInWithProvider(provider: 'google' | 'github') {
      if (!client) throw new Error('Accounts aren’t set up in this build.');
      message = null;
      const { data, error } = await client.auth.signInWithOAuth({ provider, options: { redirectTo: AUTH_REDIRECT, skipBrowserRedirect: true } });
      if (error || !data.url) return fail(new Error(error?.message ?? 'Could not start sign-in.'));
      opts.openExternal(data.url);
    },

    /** zer0bot://auth/callback?code=… (or ?error_description=…) from the browser. */
    async handleCallback(params: { code?: string; error?: string }) {
      if (!client) return;
      if (params.error) return fail(new Error(params.error));
      if (!params.code) return;
      const { error } = await client.auth.exchangeCodeForSession(params.code);
      if (error) return fail(new Error(error.message));
      message = null;
      await emit();
    },

    async signOut() {
      if (!client) return;
      if (timer) clearInterval(timer);
      timer = null;
      await client.auth.signOut().catch(() => {});
      secrets.delete('sync:key');
      opts.setSetting('syncCursor', null);
      message = null;
      await emit();
    },

    /**
     * First device: creates the account's sync key from a new passphrase. Other devices: checks the
     * passphrase against the stored verifier. The passphrase itself is never stored or sent.
     */
    async setPassphrase(passphrase: string) {
      if (!client) throw new Error('Accounts aren’t set up in this build.');
      const { data: existing, error } = await client.from('sync_keys').select('salt, check').maybeSingle();
      if (error) return fail(new Error(error.message));
      let key: Buffer;
      if (existing) {
        try {
          key = unlock(passphrase, existing.salt as string, existing.check as string);
        } catch (err) {
          return fail(err);
        }
      } else {
        const m = newKeyMaterial(passphrase);
        const { error: e2 } = await client.from('sync_keys').insert({ salt: m.salt, check: m.check });
        if (e2) return fail(new Error(e2.message));
        key = m.key;
      }
      secrets.set('sync:key', key.toString('base64'));
      message = null;
      startAutoSync();
      await syncNow();
    },

    /** Whether this account already has a passphrase (so the UI asks to enter, not create, one). */
    async hasRemoteKey() {
      if (!client) return false;
      const { data } = await client.from('sync_keys').select('user_id').maybeSingle();
      return !!data;
    },

    dispose() {
      if (timer) clearInterval(timer);
    },
  };
}

export type Account = ReturnType<typeof createAccount>;
