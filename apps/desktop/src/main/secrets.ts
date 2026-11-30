import { eq } from 'drizzle-orm';
import { maskSecret } from '@zer0bot/core';
import type { Db } from './db';
import { credentials } from './db/schema';

/** OS-backed encryption. In the app this is Electron's safeStorage. */
export interface Cipher {
  isAvailable(): boolean;
  encrypt(plain: string): Buffer;
  decrypt(cipher: Buffer): string;
}

/**
 * Stores provider secrets encrypted at rest. Only `get` returns plaintext, and it
 * must only ever be called from the main process (provider calls), never over IPC.
 */
export function createSecretStore(db: Db, cipher: Cipher) {
  return {
    set(providerId: string, secret: string): string {
      if (!cipher.isAvailable()) {
        throw new Error('Secure OS storage is unavailable; refusing to store the key in plaintext.');
      }
      const masked = maskSecret(secret);
      const row = { providerId, ciphertext: cipher.encrypt(secret), masked, updatedAt: new Date() };
      db.insert(credentials).values(row).onConflictDoUpdate({ target: credentials.providerId, set: row }).run();
      return masked;
    },
    masked(providerId: string): string | null {
      return db.select({ masked: credentials.masked }).from(credentials).where(eq(credentials.providerId, providerId)).get()?.masked ?? null;
    },
    get(providerId: string): string | null {
      const row = db.select({ c: credentials.ciphertext }).from(credentials).where(eq(credentials.providerId, providerId)).get();
      return row ? cipher.decrypt(row.c) : null;
    },
    delete(providerId: string): void {
      db.delete(credentials).where(eq(credentials.providerId, providerId)).run();
    },
  };
}

export type SecretStore = ReturnType<typeof createSecretStore>;
