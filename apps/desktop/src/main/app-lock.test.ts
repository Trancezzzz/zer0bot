import { describe, expect, it } from 'vitest';
import { createAppLock } from './app-lock';

describe('app lock', () => {
  it('starts locked when a password is set, checks it, and backs off after repeated failures', () => {
    let saved: unknown = null;
    let t = 0;
    const store = { get: () => saved, set: (v: unknown) => void (saved = v) };
    const a = createAppLock(store, () => t);
    expect(a.isLocked()).toBe(false);
    expect(a.setPassword('hunter22', undefined).ok).toBe(true);
    expect(JSON.stringify(saved)).not.toContain('hunter22');

    const b = createAppLock(store, () => t);
    expect(b.isLocked()).toBe(true);
    for (let i = 0; i < 3; i++) expect(b.unlock('nope').error).toBe('Wrong password.');
    expect(b.unlock('hunter22').error).toMatch(/Too many tries/);
    t += 3000;
    expect(b.unlock('hunter22').ok).toBe(true);
    expect(b.isLocked()).toBe(false);

    expect(b.setPassword(null, 'wrong').ok).toBe(false);
    expect(b.setPassword(null, 'hunter22').ok).toBe(true);
    b.lock();
    expect(b.isLocked()).toBe(false);
  });
});
