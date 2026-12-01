/**
 * The zer0bot account server (Supabase project "Zer0bot"). The publishable key is public by
 * design: row-level security on the server is what keeps each user's (already encrypted) data
 * private. ZER0BOT_SUPABASE_URL / _KEY override for development; set both to "" to hide accounts.
 */
export const SUPABASE_URL = process.env['ZER0BOT_SUPABASE_URL'] ?? 'https://uavkzzmendqlklwhssbk.supabase.co';
export const SUPABASE_PUBLISHABLE_KEY = process.env['ZER0BOT_SUPABASE_KEY'] ?? 'sb_publishable_jmbGyN2UDWWxe5jkM8akDQ_iAncuhmj';
