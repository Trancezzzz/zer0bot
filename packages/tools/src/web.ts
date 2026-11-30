import { lookup } from 'node:dns/promises';
import { isIP } from 'node:net';
import type { Tool, ToolContext } from './types';

const MAX_CHARS = 20_000;
const UA = 'zer0bot/0.1 (+https://github.com/zer0bot)';

/** True for loopback, private, link-local, CGNAT and unspecified addresses (v4 and v6). */
export function isPrivateAddress(ip: string): boolean {
  if (isIP(ip) === 6) {
    const v = ip.toLowerCase();
    if (v === '::1' || v === '::') return true;
    if (v.startsWith('::ffff:')) return isPrivateAddress(v.slice(7));
    return /^(fc|fd|fe8|fe9|fea|feb)/.test(v);
  }
  const [a = 0, b = 0] = ip.split('.').map(Number);
  return a === 10 || a === 127 || a === 0 || (a === 169 && b === 254) || (a === 172 && b >= 16 && b <= 31) || (a === 192 && b === 168) || (a === 100 && b >= 64 && b <= 127);
}

/** Only public http(s) hosts: stops a model from using read_url to probe your local network. */
async function assertPublicUrl(raw: string): Promise<URL> {
  let url: URL;
  try {
    url = new URL(raw);
  } catch {
    throw new Error(`Not a valid URL: ${raw}`);
  }
  if (url.protocol !== 'http:' && url.protocol !== 'https:') throw new Error('Only http and https URLs can be read.');
  const host = url.hostname.replace(/^\[|\]$/g, '');
  if (host === 'localhost' || host.endsWith('.localhost') || host.endsWith('.local')) throw new Error('Local addresses are blocked.');
  const addrs = isIP(host) ? [host] : (await lookup(host, { all: true })).map((a) => a.address);
  if (addrs.some(isPrivateAddress)) throw new Error('Private-network addresses are blocked.');
  return url;
}

/** Minimal robots.txt check for user-agent "*" (and "zer0bot"): longest matching rule wins. */
export function robotsAllows(robots: string, path: string): boolean {
  let applies = false;
  let inGroup = false;
  const rules: { allow: boolean; prefix: string }[] = [];
  for (const raw of robots.split(/\r?\n/)) {
    const line = raw.replace(/#.*/, '').trim();
    const m = /^([a-z-]+)\s*:\s*(.*)$/i.exec(line);
    if (!m) continue;
    const [, key = '', value = ''] = m;
    if (key.toLowerCase() === 'user-agent') {
      if (!inGroup) applies = false;
      inGroup = true;
      if (value === '*' || value.toLowerCase() === 'zer0bot') applies = true;
    } else {
      inGroup = false;
      if (applies && /^(dis)?allow$/i.test(key) && value) rules.push({ allow: key.toLowerCase() === 'allow', prefix: value.replace(/\*$/, '') });
    }
  }
  const match = rules.filter((r) => path.startsWith(r.prefix)).sort((a, b) => b.prefix.length - a.prefix.length)[0];
  return match ? match.allow : true;
}

const ENTITIES: Record<string, string> = { amp: '&', lt: '<', gt: '>', quot: '"', apos: "'", nbsp: ' ', mdash: '—', ndash: '–', hellip: '…', rsquo: '’', lsquo: '‘', rdquo: '”', ldquo: '“' };

/** Readable text from HTML: drops chrome (scripts, nav, footers, forms), keeps headings and paragraphs. */
export function htmlToText(html: string): { title: string; text: string } {
  const title = /<title[^>]*>([\s\S]*?)<\/title>/i.exec(html)?.[1]?.trim() ?? '';
  const main = /<(main|article)\b[\s\S]*?<\/\1>/i.exec(html)?.[0] ?? html;
  const text = main
    .replace(/<(script|style|noscript|svg|nav|footer|header|aside|form|iframe|template)\b[\s\S]*?<\/\1>/gi, ' ')
    .replace(/<!--[\s\S]*?-->/g, ' ')
    .replace(/<(br|\/p|\/div|\/li|\/h[1-6]|\/tr|\/section|\/article)\s*\/?>/gi, '\n')
    .replace(/<h([1-6])[^>]*>/gi, (_, n: string) => `\n${'#'.repeat(Number(n))} `)
    .replace(/<li[^>]*>/gi, '\n- ')
    .replace(/<[^>]+>/g, ' ')
    .replace(/&(#x?[0-9a-f]+|[a-z]+);/gi, (m, e: string) =>
      e[0] === '#' ? String.fromCodePoint(e[1]?.toLowerCase() === 'x' ? parseInt(e.slice(2), 16) : Number(e.slice(1))) : (ENTITIES[e.toLowerCase()] ?? m),
    )
    .replace(/[ \t\f\v]+/g, ' ')
    .replace(/\n\s*\n\s*/g, '\n\n')
    .trim();
  return { title: decode(title), text };
}
const decode = (s: string) => s.replace(/&amp;/g, '&').replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&quot;/g, '"').replace(/&#39;/g, "'");

export async function fetchReadable(raw: string, ctx: ToolContext): Promise<{ url: string; title: string; text: string }> {
  const f = ctx.fetch ?? fetch;
  let url = await assertPublicUrl(raw);
  const robots = await f(`${url.origin}/robots.txt`, { headers: { 'user-agent': UA }, signal: AbortSignal.any([ctx.signal, AbortSignal.timeout(5000)]) })
    .then((r) => (r.ok ? r.text() : ''))
    .catch(() => '');
  if (!robotsAllows(robots, url.pathname + url.search)) throw new Error(`${url.hostname} asks bots not to read this page (robots.txt).`);
  // Follow redirects by hand so every hop is re-checked against the private-network block.
  let res: Response | null = null;
  for (let hop = 0; hop < 5; hop++) {
    res = await f(url, { redirect: 'manual', headers: { 'user-agent': UA, accept: 'text/html,text/plain,*/*;q=0.5' }, signal: AbortSignal.any([ctx.signal, AbortSignal.timeout(20_000)]) });
    const loc = res.status >= 300 && res.status < 400 ? res.headers.get('location') : null;
    if (!loc) break;
    url = await assertPublicUrl(new URL(loc, url).toString());
  }
  if (!res?.ok) throw new Error(`Couldn't read ${url.hostname}: HTTP ${res?.status}`);
  const type = res.headers.get('content-type') ?? '';
  const body = await res.text();
  const { title, text } = type.includes('html') ? htmlToText(body) : { title: url.pathname, text: body };
  return { url: url.toString(), title: title || url.hostname, text: text.slice(0, MAX_CHARS) + (text.length > MAX_CHARS ? '\n\n[truncated]' : '') };
}

export const readUrl: Tool<{ url: string }> = {
  name: 'read_url',
  title: 'Read a web page',
  risk: 'external',
  description: 'Fetch a public web page and return its readable text. Respects robots.txt; private-network addresses are blocked.',
  parameters: { type: 'object', properties: { url: { type: 'string', description: 'Full http(s) URL' } }, required: ['url'] },
  async run({ url }, ctx) {
    try {
      const page = await fetchReadable(String(url), ctx);
      return { content: `# ${page.title}\n${page.url}\n\n${page.text}`, citations: [{ url: page.url, title: page.title }] };
    } catch (err) {
      return { content: err instanceof Error ? err.message : String(err), isError: true };
    }
  },
};

export type SearchConfig = { kind: 'tavily'; apiKey: string } | { kind: 'brave'; apiKey: string } | { kind: 'searxng'; baseUrl: string };

interface Hit {
  title: string;
  url: string;
  snippet: string;
}

async function search(cfg: SearchConfig, query: string, ctx: ToolContext): Promise<Hit[]> {
  const f = ctx.fetch ?? fetch;
  const signal = AbortSignal.any([ctx.signal, AbortSignal.timeout(20_000)]);
  if (cfg.kind === 'tavily') {
    const res = await f('https://api.tavily.com/search', {
      method: 'POST',
      headers: { 'content-type': 'application/json', authorization: `Bearer ${cfg.apiKey}` },
      body: JSON.stringify({ query, max_results: 6 }),
      signal,
    });
    if (!res.ok) throw new Error(`Tavily search failed: HTTP ${res.status}`);
    const j = (await res.json()) as { results: { title: string; url: string; content: string }[] };
    return j.results.map((r) => ({ title: r.title, url: r.url, snippet: r.content }));
  }
  if (cfg.kind === 'brave') {
    const res = await f(`https://api.search.brave.com/res/v1/web/search?${new URLSearchParams({ q: query, count: '6' })}`, {
      headers: { accept: 'application/json', 'x-subscription-token': cfg.apiKey },
      signal,
    });
    if (!res.ok) throw new Error(`Brave search failed: HTTP ${res.status}`);
    const j = (await res.json()) as { web?: { results: { title: string; url: string; description: string }[] } };
    return (j.web?.results ?? []).map((r) => ({ title: r.title, url: r.url, snippet: htmlToText(r.description).text }));
  }
  const res = await f(`${cfg.baseUrl.replace(/\/+$/, '')}/search?${new URLSearchParams({ q: query, format: 'json' })}`, { signal });
  if (!res.ok) throw new Error(`SearXNG search failed: HTTP ${res.status} (is the JSON format enabled?)`);
  const j = (await res.json()) as { results: { title: string; url: string; content?: string }[] };
  return j.results.slice(0, 6).map((r) => ({ title: r.title, url: r.url, snippet: r.content ?? '' }));
}

export function webSearch(cfg: SearchConfig): Tool<{ query: string }> {
  return {
    name: 'web_search',
    title: 'Search the web',
    risk: 'external',
    description: 'Search the web for current information. Returns titles, URLs and snippets; use read_url to read a result in full.',
    parameters: { type: 'object', properties: { query: { type: 'string' } }, required: ['query'] },
    async run({ query }, ctx) {
      try {
        const hits = await search(cfg, String(query), ctx);
        if (!hits.length) return { content: 'No results.' };
        return {
          content: hits.map((h, i) => `[${i + 1}] ${h.title}\n${h.url}\n${h.snippet}`).join('\n\n'),
          citations: hits.map((h) => ({ url: h.url, title: h.title })),
        };
      } catch (err) {
        return { content: err instanceof Error ? err.message : String(err), isError: true };
      }
    },
  };
}
