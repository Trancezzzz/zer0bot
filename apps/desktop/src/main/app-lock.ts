import { randomBytes, scryptSync, timingSafeEqual } from 'node:crypto';

interface Stored {
  salt: string;
  hash: string;
}

const hashOf = (password: string, salt: string) => scryptSync(password.normalize('NFKC'), Buffer.from(salt, 'base64'), 32, { N: 1 << 15, maxmem: 64 * 1024 * 1024 });

/**
 * Optional app lock. While locked, the IPC layer refuses everything except the lock channels,
 * so the lock is enforced in the main process, not just drawn over the UI.
 */
export function createAppLock(store: { get: () => unknown; set: (v: Stored | null) => void }, now = () => Date.now()) {
  const stored = () => {
    const v = store.get() as Stored | null;
    return v && typeof v.salt === 'string' && typeof v.hash === 'string' ? v : null;
  };
  let locked = stored() !== null;
  let failures = 0;
  let retryAt = 0;

  const matches = (password: string) => {
    const s = stored();
    return !!s && timingSafeEqual(hashOf(password, s.salt), Buffer.from(s.hash, 'base64'));
  };

  return {
    enabled: () => stored() !== null,
    isLocked: () => locked,
    lock() {
      if (stored()) locked = true;
    },
    /** Wrong guesses back off: 0, 0, 0, then 2s, 4s, 8s… capped at 5 minutes. */
    unlock(password: string): { ok: boolean; error?: string } {
      const wait = retryAt - now();
      if (wait > 0) return { ok: false, error: `Too many tries. Wait ${Math.ceil(wait / 1000)}s.` };
      if (!matches(password)) {
        failures++;
        if (failures >= 3) retryAt = now() + Math.min(300_000, 1000 * 2 ** (failures - 2));
        return { ok: false, error: 'Wrong password.' };
      }
      failures = 0;
      locked = false;
      return { ok: true };
    },
    /** Biometric success from the OS (Touch ID). */
    unlockTrusted() {
      failures = 0;
      locked = false;
    },
    /** Turns the lock on, changes it, or (password null) turns it off. Needs the current password if one is set. */
    setPassword(password: string | null, current: string | undefined): { ok: boolean; error?: string } {
      if (stored() && !matches(current ?? '')) return { ok: false, error: 'Current password is wrong.' };
      if (password === null) store.set(null);
      else {
        const salt = randomBytes(16).toString('base64');
        store.set({ salt, hash: hashOf(password, salt).toString('base64') });
      }
      return { ok: true };
    },
  };
}

export type AppLock = ReturnType<typeof createAppLock>;
