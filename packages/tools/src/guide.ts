import type { ToolDef } from '@zer0bot/core';

/** When to reach for each built-in tool. Tools not listed here (MCP) rely on their own description. */
const WHEN: Record<string, string> = {
  web_search: 'anything recent, current or that you are not sure of; then read the best results with read_url and cite them',
  read_url: 'open a link the user gives you, or a search result, to read it in full',
  date_time: 'today’s date or time, days of the week, and date arithmetic; never guess the date',
  weather: 'current weather and the forecast for a place',
  currency_convert: 'converting money between currencies at current rates',
  calculator: 'any arithmetic beyond the trivial',
  code_runner: 'computing, transforming data or checking a JavaScript snippet (no network, no files)',
  sandbox_run: 'your own Linux computer (Alpine, root, internet): install packages with apk, run Python or scripts, download and process files',
  sandbox_write_file: 'save files in your Linux computer’s /workspace (they persist between chats)',
  sandbox_read_file: 'read files from your Linux computer’s /workspace',
  local_files: 'read files in folders the user shared with you',
  knowledge_search: 'questions about this bot’s attached documents; search them before answering from memory',
  remember: 'when the user asks you to remember something about them',
};

/**
 * System-prompt guidance for the tools a chat actually has: use them on your own, prefer them to
 * guessing, and when each one fits. Kept short: small local models follow brief prompts better.
 */
export function toolGuide(tools: ToolDef[]): string {
  const hints = tools.flatMap((t) => (WHEN[t.name] ? [`- ${t.name}: ${WHEN[t.name]}.`] : []));
  const extra = tools.filter((t) => !WHEN[t.name]).map((t) => t.name);
  return [
    'You have tools and can use them yourself, without asking first. Use them whenever they make the answer more accurate or current, instead of guessing or saying you cannot browse, calculate or run code.',
    ...(hints.length ? ['When to use them:', ...hints] : []),
    ...(extra.length ? [`Also available: ${extra.join(', ')} (see their descriptions).`] : []),
    'Chain tools when a task needs several steps. Tell the user what you found, not how the tools work. If a tool fails, try another way or say what went wrong.',
  ].join('\n');
}
