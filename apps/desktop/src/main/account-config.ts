/**
 * The zer0bot account server (Supabase). The publishable key is public by design: row-level security
 * on the server is what keeps each user's (already encrypted) data private.
 * Empty = accounts are hidden in this build. ZER0BOT_SUPABASE_URL / _KEY override for development.
 */
export const SUPABASE_URL = process.env['ZER0BOT_SUPABASE_URL'] ?? '';
export const SUPABASE_PUBLISHABLE_KEY = process.env['ZER0BOT_SUPABASE_KEY'] ?? '';
