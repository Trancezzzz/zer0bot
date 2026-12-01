import { mkdtempSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { createClient } from '@supabase/supabase-js';
import { describe, expect, it } from 'vitest';
import { createAccount } from './account';
import { PROJECT_PUBLISHABLE_KEY as SUPABASE_PUBLISHABLE_KEY, PROJECT_URL as SUPABASE_URL } from './account-config';
import { createAttachmentStore } from './attachments';
import { createBotService } from './bot-service';
import { openDatabase } from './db';
import { createProviderService } from './providers-service';
import { createSecretStore } from './secrets';

// Opt-in, against the real Supabase project: ZER0BOT_LIVE_SYNC="<email>:<password>" of a test user.
const creds = process.env['ZER0BOT_LIVE_SYNC'];

function device() {
  const db = openDatabase(':memory:', join(import.meta.dirname, '../../drizzle'));
  const secrets = createSecretStore(db, { isAvailable: () => true, encrypt: (s) => Buffer.from(s), decrypt: (b) => b.toString() });
  const bots = createBotService(db, createProviderService(db, secrets), createAttachmentStore(mkdtempSync(join(tmpdir(), 'z0-live-'))));
  const settings = new Map<string, unknown>();
  const account = createAccount({
    url: SUPABASE_URL, publishableKey: SUPABASE_PUBLISHABLE_KEY, db, secrets,
    getSetting: (k) => settings.get(k) ?? null, setSetting: (k, v) => settings.set(k, v),
    openExternal: () => {}, onChange: () => {},
  });
  return { db, bots, secrets, account };
}

describe.runIf(creds)('account + sync against the real server', () => {
  it('syncs a bot and a chat from one device to another through Supabase', async () => {
    const [email, password] = creds!.split(':') as [string, string];
    // Sign in with the official SDK and hand the session to both devices (as a browser sign-in would).
    const sb = createClient(SUPABASE_URL, SUPABASE_PUBLISHABLE_KEY, { auth: { persistSession: false } });
    const { data, error } = await sb.auth.signInWithPassword({ email, password });
    expect(error).toBeNull();
    const ref = new URL(SUPABASE_URL).hostname.split('.')[0];
    const a = device();
    const b = device();
    for (const d of [a, b]) d.secrets.set(`auth:sb-${ref}-auth-token`, JSON.stringify(data.session));

    expect((await a.account.status()).user?.email).toBe(email);
    const bot = a.bots.create({ name: 'Synced Bot', color: '#123456', systemPrompt: 'You are synced.' });
    const { conversationId } = a.bots.open(bot.id);
    a.db.sqlite.prepare("INSERT INTO messages (id, conversation_id, parent_id, role, content, created_at) VALUES ('live-m1', ?, NULL, 'user', '[{\"type\":\"text\",\"text\":\"over the wire\"}]', 1)").run(conversationId);
    a.db.sqlite.prepare("UPDATE conversations SET active_leaf_id = 'live-m1' WHERE id = ?").run(conversationId);

    await a.account.setPassphrase('live test passphrase'); // first device: creates the key, then syncs
    const sa = await a.account.status();
    expect(sa.message).toBeNull();
    expect(sa.sync).toBe('on');
    expect(sa.pending).toBe(0);

    expect(await b.account.hasRemoteKey()).toBe(true);
    await expect(b.account.setPassphrase('wrong passphrase!!')).rejects.toThrow(/Wrong sync passphrase/);
    await b.account.setPassphrase('live test passphrase');
    expect((await b.account.status()).message).toBeNull();
    expect(b.bots.list().map((x) => x.name)).toEqual(['Synced Bot']);
    expect(b.bots.messages(conversationId).map((m) => m.content)).toEqual([[{ type: 'text', text: 'over the wire' }]]);

    // What the server holds is ciphertext only.
    const { data: rows } = await sb.from('sync_records').select('ciphertext');
    expect(rows!.length).toBeGreaterThan(0);
    expect(rows!.every((r) => !String(r.ciphertext ?? '').includes('Synced Bot'))).toBe(true);
    a.account.dispose();
    b.account.dispose();
  }, 120_000);
});
