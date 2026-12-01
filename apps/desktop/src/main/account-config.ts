/**
 * The zer0bot account server (Supabase project "Zer0bot"). The publishable key is public by
 * design: row-level security on the server is what keeps each user's (already encrypted) data
 * private.
 */
export const PROJECT_URL = 'https://uavkzzmendqlklwhssbk.supabase.co';
export const PROJECT_PUBLISHABLE_KEY = 'sb_publishable_jmbGyN2UDWWxe5jkM8akDQ_iAncuhmj';

/** Off until the server's Google/GitHub sign-in and redirect URL are set up; the Account tab stays hidden. */
const ACCOUNTS_LIVE = false;

// ZER0BOT_SUPABASE_URL / _KEY override (e.g. to try accounts in development); "" hides accounts.
export const SUPABASE_URL = process.env['ZER0BOT_SUPABASE_URL'] ?? (ACCOUNTS_LIVE ? PROJECT_URL : '');
export const SUPABASE_PUBLISHABLE_KEY = process.env['ZER0BOT_SUPABASE_KEY'] ?? (ACCOUNTS_LIVE ? PROJECT_PUBLISHABLE_KEY : '');
