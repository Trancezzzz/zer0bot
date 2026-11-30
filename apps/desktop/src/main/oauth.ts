import { createHash, randomBytes } from 'node:crypto';
import { createServer } from 'node:http';
import type { AddressInfo } from 'node:net';

/** A provider's *official* third-party sign-in. Add one here to light up "Sign in with …". */
export interface OAuthProvider {
  id: string;
  authorizeUrl(callbackUrl: string, codeChallenge: string, state: string): string;
  /** Exchanges the authorization code for an API key (or token) stored like any other key. */
  exchange(code: string, codeVerifier: string, fetchImpl?: typeof fetch): Promise<string>;
}

/** OpenRouter's documented OAuth PKCE flow: https://openrouter.ai/docs/use-cases/oauth-pkce */
export const openRouterOAuth: OAuthProvider = {
  id: 'openrouter',
  authorizeUrl: (callbackUrl, challenge, state) =>
    `https://openrouter.ai/auth?${new URLSearchParams({ callback_url: `${callbackUrl}?state=${state}`, code_challenge: challenge, code_challenge_method: 'S256' })}`,
  async exchange(code, verifier, fetchImpl = fetch) {
    const res = await fetchImpl('https://openrouter.ai/api/v1/auth/keys', {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ code, code_verifier: verifier, code_challenge_method: 'S256' }),
    });
    if (!res.ok) throw new Error(`OpenRouter sign-in failed: HTTP ${res.status}`);
    const { key } = (await res.json()) as { key?: string };
    if (!key) throw new Error('OpenRouter sign-in returned no key');
    return key;
  },
};

export const OAUTH_PROVIDERS: Record<string, OAuthProvider> = { openrouter: openRouterOAuth };

const b64url = (b: Buffer) => b.toString('base64').replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');

export function pkcePair() {
  const verifier = b64url(randomBytes(32));
  return { verifier, challenge: b64url(createHash('sha256').update(verifier).digest()) };
}

const DONE_PAGE = (ok: boolean, msg: string) =>
  `<!doctype html><meta charset="utf-8"><title>zer0bot</title><body style="font:16px system-ui;background:#0a0a0b;color:#ededed;display:grid;place-items:center;height:100vh;margin:0"><div style="text-align:center"><div style="width:40px;height:40px;border:6px solid #00e5ff;border-radius:50%;margin:0 auto 16px"></div><p>${ok ? 'Signed in. You can close this tab and return to zer0bot.' : 'Sign-in failed: '}${msg}</p></div>`;

/**
 * Runs a PKCE sign-in: listens on a temporary 127.0.0.1 port, opens the provider's page in the
 * system browser, and resolves with the key once the browser is redirected back.
 */
export async function runOAuth(provider: OAuthProvider, openExternal: (url: string) => unknown, timeoutMs = 5 * 60_000, fetchImpl?: typeof fetch): Promise<string> {
  const { verifier, challenge } = pkcePair();
  const state = b64url(randomBytes(16));
  let finish!: (r: { code?: string; error?: string }) => void;
  const result = new Promise<{ code?: string; error?: string }>((r) => (finish = r));

  const server = createServer((req, res) => {
    const url = new URL(req.url ?? '/', 'http://127.0.0.1');
    if (url.pathname !== '/callback') return void res.writeHead(404).end();
    const code = url.searchParams.get('code');
    const ok = !!code && url.searchParams.get('state') === state;
    res.writeHead(ok ? 200 : 400, { 'content-type': 'text/html; charset=utf-8' }).end(DONE_PAGE(ok, ok ? '' : 'invalid or missing code.'));
    finish(ok ? { code: code! } : { error: 'Sign-in was cancelled or the response was invalid.' });
  });
  await new Promise<void>((r) => server.listen(0, '127.0.0.1', r));
  const callback = `http://127.0.0.1:${(server.address() as AddressInfo).port}/callback`;
  const timer = setTimeout(() => finish({ error: 'Sign-in timed out.' }), timeoutMs);
  try {
    await openExternal(provider.authorizeUrl(callback, challenge, state));
    const r = await result;
    if (!r.code) throw new Error(r.error);
    return await provider.exchange(r.code, verifier, fetchImpl);
  } finally {
    clearTimeout(timer);
    server.close();
  }
}
