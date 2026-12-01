/**
 * UI strings. English ships first; a new language is a copy of `en` with translated values,
 * registered in `catalogs`. Keys are typed, so a missing or misspelled key fails typecheck.
 * Use `{name}` placeholders, never string concatenation, so translators can reorder words.
 */
const en = {
  'empty.title': 'What are we building today?',
  'empty.readyBuiltin': '{bot} is ready. Pick a starter or type your own.',
  'empty.readyCustom': 'Chatting with {bot}. Pick a starter or type your own.',
  'empty.suggestions': 'Suggestions',
  'composer.placeholder': 'Message {bot}',
  'composer.attach': 'Attach files',
  'composer.attachHint': 'Attach files (or drop / paste them)',
  'composer.send': 'Send',
  'composer.stop': 'Stop (Esc)',
  'composer.hint': '/ for commands · @ for bots',
  'voice.input': 'Voice input',
  'voice.stop': 'Stop recording and transcribe',
  'voice.working': 'Transcribing…',
  'voice.readAloud': 'Read aloud',
  'voice.stopReading': 'Stop reading',
  'lock.title': 'zer0bot is locked',
  'lock.password': 'Password',
  'lock.unlock': 'Unlock',
  'lock.touchId': 'Use Touch ID',
  'update.ready': 'zer0bot {version} is ready.',
  'update.restart': 'Restart to update',
  'update.later': 'Later',
} as const;

export type MessageKey = keyof typeof en;
type Catalog = Record<MessageKey, string>;

const catalogs: Record<string, Catalog> = { en };

/** The OS / Chromium UI language, e.g. "en-GB" → falls back to "en" when there's no exact catalog. */
export const locale = navigator.language || 'en';
const catalog: Catalog = catalogs[locale] ?? catalogs[locale.split('-')[0]!] ?? en;
document.documentElement.lang = catalogs[locale] || catalogs[locale.split('-')[0]!] ? locale : 'en';

export function t(key: MessageKey, vars?: Record<string, string | number>): string {
  const s = catalog[key] ?? en[key];
  return vars ? s.replace(/\{(\w+)\}/g, (m, k: string) => (k in vars ? String(vars[k]) : m)) : s;
}

