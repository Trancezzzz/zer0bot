export const PROTOCOL = 'zer0bot';

export type DeepLink =
  | { kind: 'chat'; conversationId: string }
  | { kind: 'new'; bot?: string; prompt?: string }
  | { kind: 'quick'; prompt?: string }
  /** Sign-in returning from the browser: zer0bot://auth/callback?code=… */
  | { kind: 'auth'; code?: string; error?: string };

const SAFE_ID = /^[A-Za-z0-9-]{1,64}$/;

/**
 * Parses `zer0bot://` links from other apps. Links only open or prefill: they never send a
 * message on their own, so a web page can't make zer0bot talk to a model behind your back.
 *   zer0bot://chat/<conversationId>
 *   zer0bot://new?bot=<name or id>&prompt=<text>
 *   zer0bot://quick?prompt=<text>
 */
export function parseDeepLink(raw: string): DeepLink | null {
  // URL() would quietly normalise "chat/../../x" into "x"; treat traversal as malformed instead.
  if (/(^|\/)(\.|%2e){2}(\/|$)/i.test(raw.split('?')[0] ?? '')) return null;
  let url: URL;
  try {
    url = new URL(raw);
  } catch {
    return null;
  }
  if (url.protocol !== `${PROTOCOL}:`) return null;
  // `zer0bot://chat/x` parses with host "chat"; tolerate `zer0bot:chat/x` too.
  const [kind, ...rest] = `${url.host}${url.pathname}`.split('/').filter(Boolean);
  const prompt = url.searchParams.get('prompt')?.slice(0, 20_000) || undefined;
  if (kind === 'chat' && rest[0] && SAFE_ID.test(rest[0])) return { kind: 'chat', conversationId: rest[0] };
  if (kind === 'new') {
    const bot = url.searchParams.get('bot')?.slice(0, 64) || undefined;
    return { kind: 'new', bot, prompt };
  }
  if (kind === 'quick') return { kind: 'quick', prompt };
  if (kind === 'auth' && rest[0] === 'callback') {
    const code = url.searchParams.get('code') ?? undefined;
    const error = url.searchParams.get('error_description') ?? url.searchParams.get('error') ?? undefined;
    return { kind: 'auth', code: code && /^[\w-]{1,512}$/.test(code) ? code : undefined, error: error?.slice(0, 300) };
  }
  return null;
}

/** Windows/Linux pass the link as a command-line argument. */
export const findDeepLink = (argv: string[]) => argv.find((a) => a.startsWith(`${PROTOCOL}://`) || a.startsWith(`${PROTOCOL}:`));
