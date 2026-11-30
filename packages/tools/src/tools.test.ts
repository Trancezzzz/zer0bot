import { mkdirSync, mkdtempSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { http, HttpResponse } from 'msw';
import { setupServer } from 'msw/node';
import { afterAll, afterEach, beforeAll, describe, expect, it } from 'vitest';
import { calculator, evaluate } from './calculator';
import { parseTextToolCalls, toolInstructions } from './fallback';
import { localFiles } from './files';
import { htmlToText, isPrivateAddress, readUrl, robotsAllows, webSearch } from './web';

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
});
