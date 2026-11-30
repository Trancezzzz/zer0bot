import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { openDatabase } from './db';
import { credentials } from './db/schema';
import { createSecretStore, type Cipher } from './secrets';

// Reversible fake standing in for safeStorage.
const fakeCipher: Cipher = {
  isAvailable: () => true,
  encrypt: (s) => Buffer.from(s, 'utf8').reverse(),
  decrypt: (b) => Buffer.from(b).reverse().toString('utf8'),
};

const migrations = join(import.meta.dirname, '../../drizzle');
const setup = (cipher = fakeCipher) => {
  const db = openDatabase(':memory:', migrations);
  return { db, store: createSecretStore(db, cipher) };
};

describe('secret store', () => {
  it('round-trips, masks, and never stores plaintext', () => {
    const { db, store } = setup();
    expect(store.set('openai', 'sk-supersecretvalue1234')).toBe('sk-…1234');
    expect(store.masked('openai')).toBe('sk-…1234');
    expect(store.get('openai')).toBe('sk-supersecretvalue1234');
    const raw = db.select().from(credentials).get()!;
    expect(raw.ciphertext.toString('utf8')).not.toContain('supersecret');
  });

  it('overwrites and deletes', () => {
    const { store } = setup();
    store.set('anthropic', 'sk-ant-first-aaaa1111');
    store.set('anthropic', 'sk-ant-second-bbbb2222');
    expect(store.get('anthropic')).toBe('sk-ant-second-bbbb2222');
    store.delete('anthropic');
    expect(store.masked('anthropic')).toBeNull();
  });

  it('refuses to store when OS encryption is unavailable', () => {
    const { store } = setup({ ...fakeCipher, isAvailable: () => false });
    expect(() => store.set('openai', 'sk-whatever-9999')).toThrow(/unavailable/);
  });
});

describe('schema', () => {
  it('supports branching via parent ids and cascades on delete', async () => {
    const { db } = setup();
    const { conversations, messages } = await import('./db/schema');
    const conv = db.insert(conversations).values({}).returning().get();
    const root = db.insert(messages).values({ conversationId: conv.id, role: 'user', content: [] }).returning().get();
    for (let i = 0; i < 2; i++) {
      db.insert(messages).values({ conversationId: conv.id, parentId: root.id, role: 'assistant', content: [] }).run();
    }
    expect(db.select().from(messages).all()).toHaveLength(3);
    db.delete(conversations).run();
    expect(db.select().from(messages).all()).toHaveLength(0);
  });
});
