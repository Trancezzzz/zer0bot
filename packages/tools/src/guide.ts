import type { ToolDef } from '@zer0bot/core';

/** When to reach for each built-in tool. Tools not listed here (MCP) rely on their own description. */
const WHEN: Record<string, string> = {
  web_search: 'facts about specific people, shows, games, products, companies, places or events; anything recent, current or that you are not sure of. Then read the best results with read_url and cite them',
  read_url: 'open a link the user gives you, or a search result, to read it in full',
  date_time: 'today’s date or time, days of the week, and date arithmetic; never guess the date',
  weather: 'current weather and the forecast for a place',
  currency_convert: 'converting money between currencies at current rates',
  calculator: 'any arithmetic beyond the trivial',
  code_runner: 'computing, transforming data or checking a JavaScript snippet (no network, no files)',
  sandbox_run:
    'your own Linux computer (Alpine, root, internet). Do your work here: run Python, shell or other code, install packages with apk or pip, download, convert and analyse files, and test anything before you claim it works',
  sandbox_write_file: 'save files in your Linux computer’s /workspace (they persist between chats)',
  sandbox_read_file: 'read files from your Linux computer’s /workspace',
  local_files: 'read files in folders the user shared with you',
  knowledge_search: 'questions about the attached documents (this bot’s and this project’s); search them before answering from memory',
  remember: 'when the user asks you to remember something about them',
};

/**
 * System-prompt guidance for the tools a chat actually has: use them on your own, ground facts in
 * them instead of memory, and when each one fits. Kept short: small local models follow brief prompts better.
 */
export function toolGuide(tools: ToolDef[]): string {
  const names = new Set(tools.map((t) => t.name));
  const hints = tools.flatMap((t) => (WHEN[t.name] ? [`- ${t.name}: ${WHEN[t.name]}.`] : []));
  const extra = tools.filter((t) => !WHEN[t.name]).map((t) => t.name);
  return [
    'You have tools and can use them yourself, without asking first. Use them whenever they make the answer more accurate or current, instead of guessing or saying you cannot browse, calculate or run code.',
    ...(names.has('web_search')
      ? ['Never invent names, cast lists, quotes, dates, numbers or links. If you are not sure a specific fact is right, search first; if you still cannot verify it, say so. Say if the thing the user asked about does not exist or is something else (for example a game, not a show).']
      : []),
    ...(names.has('sandbox_run') ? ['You have your own Linux computer. Prefer it for running code, working with files and multi-step jobs, and check results there before reporting them.'] : []),
    ...(hints.length ? ['When to use them:', ...hints] : []),
    ...(extra.length ? [`Also available: ${extra.join(', ')} (see their descriptions).`] : []),
    'Chain tools when a task needs several steps. Tell the user what you found, not how the tools work. If a tool fails, try another way or say what went wrong. Never repeat the same line or list item over and over.',
  ].join('\n');
}

/** Deep research mode: an extended agent turn that investigates before it writes. */
export const RESEARCH_GUIDE = [
  'Deep research mode is on. Investigate thoroughly before answering:',
  '1. Break the question into 3-6 sub-questions.',
  '2. For each, call web_search (try different wordings, and recency when it matters), then read_url on the 2-3 most relevant, reliable results. Aim for at least 6 distinct sources, from different sites.',
  '3. Cross-check facts that matter between sources; note where they disagree.',
  '4. Then write a report: a short summary first, then sections with headings, then "Open questions" for what you could not verify. Cite sources inline as [1], [2] matching the order you read them.',
  'Do not write the report until you have read the sources. Never cite a page you did not open.',
].join('\n');
