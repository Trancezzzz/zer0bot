import { mkdirSync, mkdtempSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { http, HttpResponse } from 'msw';
import { setupServer } from 'msw/node';
import { afterAll, afterEach, beforeAll, describe, expect, it } from 'vitest';
import { calculator, evaluate } from './calculator';
import { currencyConvert, dateTime, weather } from './extras';
import { parseTextToolCalls, toolInstructions } from './fallback';
import { toolGuide } from './guide';
import { localFiles } from './files';
import { cleanSearchQuery, htmlToText, isPrivateAddress, readUrl, robotsAllows, wantsFreshInfo, webSearch } from './web';

const server = setupServer();
beforeAll(() => server.listen({ onUnhandledFrame: 'error' }));
afterEach(() => server.resetHandlers());
afterAll(() => server.close());
const ctx = () => ({ signal: new AbortController().signal });

describe('calculator', () => {
  it('evaluates with precedence, powers and functions', () => {
    expect(evaluate('2 + 3 * 4')).toBe(14);
    expect(evaluate('2^3^2')).toBe(512);
    expect(evaluate('-(4 - 10) / 3')).toBe(2);
    expect(evaluate('sqrt(16) + max(1, 7, 3) + round(pi)')).toBe(14);
    expect(evaluate('1,200 × 1.5')).toBe(1800);
    expect(evaluate('10 % 4')).toBe(2);
  });
  it('rejects anything that is not arithmetic', async () => {
    expect(() => evaluate('process.exit()')).toThrow(/Unknown name/);
    expect(() => evaluate('2 +')).toThrow(/Unexpected end/);
    expect(() => evaluate('(1')).toThrow(/Expected \)/);
    expect(await calculator.run({ expression: '1/0' }, ctx())).toMatchObject({ isError: true });
    expect(await calculator.run({ expression: '0.1 + 0.2' }, ctx())).toEqual({ content: '0.3' });
  });
});

describe('web safety', () => {
  it('recognises private addresses', () => {
    for (const ip of ['127.0.0.1', '10.1.2.3', '192.168.0.10', '172.20.1.1', '169.254.169.254', '::1', 'fd00::1', '::ffff:127.0.0.1', '100.64.0.1']) {
      expect(isPrivateAddress(ip), ip).toBe(true);
    }
    for (const ip of ['8.8.8.8', '172.32.0.1', '2606:4700::1111']) expect(isPrivateAddress(ip), ip).toBe(false);
  });

  it('refuses local and private URLs before fetching', async () => {
    for (const url of ['http://localhost:3000', 'http://127.0.0.1/admin', 'http://169.254.169.254/latest/meta-data', 'file:///etc/passwd']) {
      expect(await readUrl.run({ url }, ctx()), url).toMatchObject({ isError: true });
    }
  });

  it('applies robots.txt rules (longest match wins)', () => {
    const robots = 'User-agent: *\nDisallow: /private\nAllow: /private/ok\n\nUser-agent: OtherBot\nDisallow: /';
    expect(robotsAllows(robots, '/public')).toBe(true);
    expect(robotsAllows(robots, '/private/x')).toBe(false);
    expect(robotsAllows(robots, '/private/ok/page')).toBe(true);
    expect(robotsAllows('', '/anything')).toBe(true);
  });

  it('extracts readable text and drops page chrome', () => {
    const { title, text } = htmlToText(
      '<html><head><title>Hi &amp; bye</title><style>.x{}</style></head><body><nav>Menu</nav><main><h1>Heading</h1><p>Para one.</p><script>evil()</script><ul><li>A</li></ul></main><footer>©</footer></body></html>',
    );
    expect(title).toBe('Hi & bye');
    expect(text).toContain('# Heading');
    expect(text).toContain('Para one.');
    expect(text).toContain('- A');
    expect(text).not.toMatch(/Menu|evil|©/);
  });
});

describe('web_search', () => {
  it('formats results and citations for each backend', async () => {
    server.use(
      http.post('https://api.tavily.com/search', async ({ request }) => {
        expect(request.headers.get('authorization')).toBe('Bearer tv-key');
        return HttpResponse.json({ results: [{ title: 'Tavily hit', url: 'https://t.example', content: 'snippet t' }] });
      }),
      http.get('https://api.search.brave.com/res/v1/web/search', ({ request }) => {
        expect(request.headers.get('x-subscription-token')).toBe('br-key');
        return HttpResponse.json({ web: { results: [{ title: 'Brave hit', url: 'https://b.example', description: '<strong>snippet</strong> b' }] } });
      }),
      http.get('https://searx.example/search', () => HttpResponse.json({ results: [{ title: 'Searx hit', url: 'https://s.example', content: 'snippet s' }] })),
    );
    const t = await webSearch({ kind: 'tavily', apiKey: 'tv-key' }).run({ query: 'q' }, ctx());
    expect(t.content).toContain('[1] Tavily hit');
    expect(t.citations).toEqual([{ url: 'https://t.example', title: 'Tavily hit' }]);
    expect((await webSearch({ kind: 'brave', apiKey: 'br-key' }).run({ query: 'q' }, ctx())).content).toContain('snippet b');
    expect((await webSearch({ kind: 'searxng', baseUrl: 'https://searx.example/' }).run({ query: 'q' }, ctx())).content).toContain('Searx hit');
  });

  it('reports backend failures as tool errors', async () => {
    server.use(http.post('https://api.tavily.com/search', () => new HttpResponse(null, { status: 401 })));
    expect(await webSearch({ kind: 'tavily', apiKey: 'bad' }).run({ query: 'q' }, ctx())).toMatchObject({ isError: true, content: expect.stringMatching(/401/) });
  });
});

describe('local_files', () => {
  it('lists and reads inside shared folders only', async () => {
    const root = mkdtempSync(join(tmpdir(), 'zer0bot-share-'));
    mkdirSync(join(root, 'docs'));
    writeFileSync(join(root, 'docs', 'plan.md'), '# Plan');
    const outside = mkdtempSync(join(tmpdir(), 'zer0bot-secret-'));
    writeFileSync(join(outside, 'secret.txt'), 'nope');
    const tool = localFiles(() => [root]);
    expect((await tool.run({ action: 'list' }, ctx())).content).toContain(root);
    expect((await tool.run({ action: 'list', path: 'docs' }, ctx())).content).toContain('plan.md');
    expect(await tool.run({ action: 'read', path: 'docs/plan.md' }, ctx())).toEqual({ content: '# Plan' });
    expect(await tool.run({ action: 'read', path: '../' + outside.split(/[\\/]/).pop() + '/secret.txt' }, ctx())).toMatchObject({ isError: true });
    expect(await tool.run({ action: 'read', path: join(outside, 'secret.txt') }, ctx())).toMatchObject({ isError: true });
  });
});

describe('text tool-call fallback', () => {
  it('describes tools and parses calls from text', () => {
    expect(toolInstructions([{ name: 'calculator', description: 'math', parameters: { type: 'object' } }])).toContain('<tool_call>');
    expect(parseTextToolCalls('Sure.\n<tool_call>{"name":"calculator","arguments":{"expression":"2+2"}}</tool_call>')).toEqual([
      { name: 'calculator', arguments: '{"expression":"2+2"}' },
    ]);
    expect(parseTextToolCalls('<tool_call>not json</tool_call>')).toEqual([]);
  });

  it('uses compact signatures and tolerates the shapes small models drift to', () => {
    const prompt = toolInstructions([{ name: 'read_url', description: 'Read a page.', parameters: { type: 'object', properties: { url: { type: 'string' }, lang: { type: 'string' } }, required: ['url'] } }]);
    expect(prompt).toContain('- read_url(url: string, lang?: string): Read a page.');
    expect(prompt).not.toContain('JSON Schema');
    // Unclosed tag, fenced JSON with "parameters", and a bare object, but only for known tools.
    expect(parseTextToolCalls('<tool_call>{"name":"read_url","arguments":{"url":"https://a.b"}}')).toEqual([{ name: 'read_url', arguments: '{"url":"https://a.b"}' }]);
    expect(parseTextToolCalls('```json\n{"name":"read_url","parameters":{"url":"https://a.b"}}\n```', ['read_url'])).toEqual([{ name: 'read_url', arguments: '{"url":"https://a.b"}' }]);
    expect(parseTextToolCalls('{"name":"read_url","arguments":{"url":"x"}}', ['read_url'])).toHaveLength(1);
    expect(parseTextToolCalls('```json\n{"name":"rm_rf","arguments":{}}\n```', ['read_url'])).toEqual([]);
  });
});

describe('read_url upgrades', () => {
  it('finds the main content, keeps code and tables, and falls back to the description', () => {
    const { text, description } = htmlToText(
      '<html><head><meta name="description" content="A page about things"></head><body><div class="sidebar">Links Links</div>' +
        '<div class="post-content"><h2>Install</h2><pre><code>npm i &lt;pkg&gt;</code></pre><table><tr><th>A</th><th>B</th></tr><tr><td>1</td><td>2</td></tr></table></div></body></html>',
    );
    expect(text).toContain('## Install');
    expect(text).toContain('```\nnpm i <pkg>\n```');
    expect(text).toContain('A | B');
    expect(text).not.toContain('Links');
    expect(description).toBe('A page about things');
  });
});

describe('free search and everyday tools (no keys)', () => {
  it('merges DuckDuckGo answers and Wikipedia results', async () => {
    server.use(
      http.get('https://api.duckduckgo.com/', () => HttpResponse.json({ Heading: 'Lisbon', AbstractText: 'Capital of Portugal.', AbstractURL: 'https://en.wikipedia.org/wiki/Lisbon', RelatedTopics: [{ Text: 'Porto - city', FirstURL: 'https://duckduckgo.com/Porto' }] })),
      http.get('https://en.wikipedia.org/w/rest.php/v1/search/page', () => HttpResponse.json({ pages: [{ key: 'Lisbon', title: 'Lisbon', excerpt: '<span>Lisbon</span> is' }, { key: 'Lisbon_Metro', title: 'Lisbon Metro', description: 'rapid transit' }] })),
    );
    const r = await webSearch({ kind: 'free', lang: 'en' }).run({ query: 'lisbon' }, ctx());
    expect(r.content).toMatch(/^\[1\] Lisbon\nhttps:\/\/en\.wikipedia\.org\/wiki\/Lisbon\nCapital of Portugal\./);
    expect(r.citations!.map((c) => c.url)).toEqual(['https://en.wikipedia.org/wiki/Lisbon', 'https://en.wikipedia.org/wiki/Lisbon_Metro', 'https://duckduckgo.com/Porto']);
  });

  it('date_time does date maths offline and validates timezones', async () => {
    const r = await dateTime.run({ date: '2026-01-01', add_days: 31, until: '2026-12-25' }, ctx());
    expect(r.content).toMatch(/\+31 days: Sunday,? 1 February 2026/);
    expect(r.content).toContain('Days until 2026-12-25: 358');
    expect(await dateTime.run({ timezone: 'Mars/Olympus' }, ctx())).toMatchObject({ isError: true });
  });

  it('weather geocodes then forecasts', async () => {
    server.use(
      http.get('https://geocoding-api.open-meteo.com/v1/search', () => HttpResponse.json({ results: [{ name: 'Portland', latitude: 45.5, longitude: -122.6, country: 'United States', admin1: 'Oregon' }, { name: 'Portland', latitude: 43.6, longitude: -70.2, country: 'United States', admin1: 'Maine' }] })),
      http.get('https://api.open-meteo.com/v1/forecast', ({ request }) => {
        expect(new URL(request.url).searchParams.get('latitude')).toBe('43.6');
        return HttpResponse.json({
          current: { temperature_2m: 3, apparent_temperature: 0, relative_humidity_2m: 80, weather_code: 71, wind_speed_10m: 12, precipitation: 0 },
          daily: { time: ['2026-12-01'], weather_code: [3], temperature_2m_max: [5], temperature_2m_min: [-1], precipitation_probability_max: [40] },
        });
      }),
    );
    const r = await weather.run({ location: 'Portland, Maine' }, ctx());
    expect(r.content).toContain('Weather for Portland, Maine, United States');
    expect(r.content).toContain('Now: 3°C (feels like 0°C), light snow');
    expect(r.content).toContain('- 2026-12-01: overcast, -1–5°C, 40% chance of precipitation');
  });

  it('knows where the user is: their timezone and weather by default, any other place on request', async () => {
    const user = { name: 'Manchester, England, United Kingdom', latitude: 53.48, longitude: -2.24, timezone: 'Europe/London', units: 'imperial' as const };
    expect((await dateTime.run({}, { ...ctx(), user })).content).toMatch(/GMT|BST/);
    expect((await dateTime.run({ timezone: 'Tokyo' }, { ...ctx(), user })).content).toMatch(/GMT\+9|JST/);
    expect((await dateTime.run({ timezone: 'new york' }, ctx())).content).toMatch(/GMT-[45]|E[SD]T/);
    let asked = '';
    server.use(
      http.get('https://api.open-meteo.com/v1/forecast', ({ request }) => {
        asked = request.url;
        return HttpResponse.json({ current: { temperature_2m: 41, apparent_temperature: 37, relative_humidity_2m: 80, weather_code: 61, wind_speed_10m: 9, precipitation: 0 }, daily: { time: [], weather_code: [], temperature_2m_max: [], temperature_2m_min: [], precipitation_probability_max: [] } });
      }),
    );
    const r = await weather.run({}, { ...ctx(), user });
    expect(r.content).toContain('Weather for Manchester, England, United Kingdom');
    expect(r.content).toContain('41°F');
    expect(new URL(asked).searchParams.get('latitude')).toBe('53.48');
    expect(await weather.run({}, ctx())).toMatchObject({ isError: true, content: expect.stringContaining('Which place?') });
  });

  it('currency_convert uses ECB rates and checks codes', async () => {
    server.use(http.get('https://api.frankfurter.dev/v1/latest', () => HttpResponse.json({ date: '2026-11-30', rates: { EUR: 92.1 } })));
    expect((await currencyConvert.run({ amount: 100, from: 'usd', to: 'eur' }, ctx())).content).toContain('€92.10');
    expect(await currencyConvert.run({ from: 'dollars', to: 'EUR' }, ctx())).toMatchObject({ isError: true });
  });
});

describe('tool guide (system prompt)', () => {
  it('describes only the tools a chat has, with when-to-use hints', () => {
    const def = (name: string) => ({ name, description: `${name} does things`, parameters: { type: 'object' } });
    const g = toolGuide([def('web_search'), def('date_time'), def('mcp_jira_create')]);
    expect(g).toContain('You have tools and can use them yourself');
    expect(g).toContain('- web_search: facts about specific people');
    expect(g).toContain('- date_time: today’s date');
    expect(g).not.toContain('sandbox_run');
    expect(g).toContain('Also available: mcp_jira_create');
    expect(g).toContain('Never invent names');
    expect(g).not.toContain('your own Linux computer');
    expect(toolGuide([def('sandbox_run'), def('calculator')])).toContain('it is your main tool');
  });
});

describe('web_search chain, recency and de-duplication', () => {
  it('falls through to the next backend when one fails, and says so', async () => {
    let ensured = 0;
    server.use(
      http.get('http://127.0.0.1:47719/search', () => new HttpResponse(null, { status: 502 })),
      http.get('https://api.duckduckgo.com/', () => HttpResponse.json({ Heading: 'TS', AbstractText: 'A language.', AbstractURL: 'https://en.wikipedia.org/wiki/TypeScript' })),
      http.get('https://en.wikipedia.org/w/rest.php/v1/search/page', () => HttpResponse.json({ pages: [] })),
    );
    const tool = webSearch([{ kind: 'searxng', baseUrl: 'http://127.0.0.1:47719', label: 'zer0bot search', ensure: async () => void ensured++ }, { kind: 'free', lang: 'en' }]);
    const r = await tool.run({ query: 'typescript' }, ctx());
    expect(ensured).toBe(1);
    expect(r.isError).toBeFalsy();
    expect(r.content).toMatch(/^\(Searched with Wikipedia \+ DuckDuckGo answers; zer0bot search: SearXNG search failed: HTTP 502/);
    expect(r.content).toContain('[1] TS');
  });

  it('restarts an unreachable local engine once and retries, and puts direct answers first', async () => {
    const calls: (boolean | undefined)[] = [];
    let up = false;
    server.use(
      http.get('http://127.0.0.1:47719/search', () =>
        up
          ? HttpResponse.json({ answers: ['42'], infoboxes: [{ infobox: 'Life', content: 'The answer.', id: 'https://en.wikipedia.org/wiki/42' }], results: [{ title: 'Page', url: 'https://x.example/p', content: 'snippet' }] })
          : HttpResponse.error(),
      ),
    );
    const tool = webSearch({ kind: 'searxng', baseUrl: 'http://127.0.0.1:47719', ensure: async (restart) => void (calls.push(restart), restart && (up = true)) });
    const r = await tool.run({ query: 'meaning of life' }, ctx());
    expect(calls).toEqual([undefined, true]); // no health probe: one normal ensure, one restart after the failed request
    expect(r.content).toMatch(/^\[1\] Life\nhttps:\/\/en\.wikipedia\.org\/wiki\/42\nThe answer\./);
    expect(r.content).toContain('[2] Page');
  });

  it('passes recency to each backend and drops duplicate pages', async () => {
    const seen: Record<string, string | null> = {};
    server.use(
      http.get('https://searx.example/search', ({ request }) => {
        seen['searxng'] = new URL(request.url).searchParams.get('time_range');
        return HttpResponse.json({ results: [
          { title: 'A', url: 'https://a.example/post/', content: 'x', publishedDate: '2026-11-30T10:00:00' },
          { title: 'A again', url: 'http://www.a.example/post#top', content: 'y' },
          { title: 'B', url: 'https://b.example', content: 'z' },
        ] });
      }),
      http.get('https://api.search.brave.com/res/v1/web/search', ({ request }) => {
        seen['brave'] = new URL(request.url).searchParams.get('freshness');
        return HttpResponse.json({ web: { results: [{ title: 'Brave', url: 'https://c.example', description: 'n' }] } });
      }),
      http.post('https://api.tavily.com/search', async ({ request }) => {
        seen['tavily'] = String(((await request.json()) as { days?: number }).days);
        return HttpResponse.json({ results: [{ title: 'T', url: 'https://t.example', content: 'c' }] });
      }),
    );
    const s = await webSearch({ kind: 'searxng', baseUrl: 'https://searx.example' }).run({ query: 'q', recency: 'week' }, ctx());
    expect(s.content).toContain('[1] A (2026-11-30)');
    expect(s.content).not.toContain('A again');
    expect(s.citations).toHaveLength(2);
    await webSearch({ kind: 'brave', apiKey: 'k' }).run({ query: 'q', recency: 'day' }, ctx());
    await webSearch({ kind: 'tavily', apiKey: 'k' }).run({ query: 'q', recency: 'month' }, ctx());
    expect(seen).toEqual({ searxng: 'week', brave: 'pd', tavily: '31' });
  });
});

describe('cleanSearchQuery', () => {
  it('keeps just the query from a model reply', () => {
    expect(cleanSearchQuery('<think>they mean the pizza place</think>\n"Joe\'s Pizza Brooklyn opening hours 2026"\nHope that helps')).toBe("Joe's Pizza Brooklyn opening hours 2026");
    expect(cleanSearchQuery('Search query: latest Node.js LTS version.')).toBe('latest Node.js LTS version');
    expect(cleanSearchQuery('   ')).toBe('');
  });
});

describe('wantsFreshInfo', () => {
  const now = new Date('2026-12-02');
  it('flags questions whose answers change over time', () => {
    for (const q of ['What is the latest version of Node?', 'who is the current CEO of OpenAI', 'Bitcoin price', 'news about the Mars mission', 'Who won the 2026 World Cup?', 'is the store still open on Sundays'])
      expect(wantsFreshInfo(q, now), q).toBe(true);
  });
  it('leaves timeless questions, old years, code and long pastes alone', () => {
    for (const q of ['Explain recursion in one sentence', 'Write a haiku about autumn', 'What happened in 1969?', 'Summarise the 2019 report', '```js\nconst latest = 1\n```', 'latest '.repeat(200)])
      expect(wantsFreshInfo(q, now), q).toBe(false);
  });
});
