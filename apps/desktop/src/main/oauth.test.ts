import { createHash } from 'node:crypto';
import { describe, expect, it } from 'vitest';
import { pkcePair, runOAuth, type OAuthProvider } from './oauth';

describe('OAuth PKCE', () => {
  it('makes a valid S256 pair', () => {
    const { verifier, challenge } = pkcePair();
    expect(verifier).toMatch(/^[\w-]{43}$/);
    expect(challenge).toBe(createHash('sha256').update(verifier).digest('base64url'));
  });

  it('receives the code on the loopback callback and exchanges it', async () => {
    const seen: { challenge: string; verifier?: string } = { challenge: '' };
    const provider: OAuthProvider = {
      id: 'test',
      authorizeUrl: (cb, challenge, state) => ((seen.challenge = challenge), `${cb}?code=abc&state=${state}`),
      exchange: async (code, verifier) => ((seen.verifier = verifier), `key-for-${code}`),
    };
    // The "browser" just follows the redirect straight to our callback.
    const key = await runOAuth(provider, (url) => fetch(url));
    expect(key).toBe('key-for-abc');
    expect(createHash('sha256').update(seen.verifier!).digest('base64url')).toBe(seen.challenge);
  });

  it('rejects a callback with the wrong state', async () => {
    const provider: OAuthProvider = { id: 't', authorizeUrl: (cb) => `${cb}?code=abc&state=forged`, exchange: async () => 'nope' };
    await expect(runOAuth(provider, (url) => fetch(url))).rejects.toThrow(/cancelled or the response was invalid/);
  });
});
