import { createServer, type Server } from 'node:http';
import type { AddressInfo } from 'node:net';

/**
 * Scripted OpenAI-compatible server for e2e tests. Streams canned replies token by token so the
 * real streaming, markdown, and branching code paths run without a real model or network.
 */
export const REPLIES = [
  [
    'Here’s a small **palindrome checker** in TypeScript:',
    '',
    '```ts',
    'export function isPalindrome(s: string): boolean {',
    "  const t = s.toLowerCase().replace(/[^a-z0-9]/g, '');",
    "  return t === [...t].reverse().join('');",
    '}',
    '```',
    '',
    '| Input | Result |',
    '| --- | --- |',
    '| `racecar` | true |',
    '| `A man, a plan, a canal: Panama` | true |',
    '| `zer0bot` | false |',
    '',
    String.raw`Over a 26-letter alphabet there are $26^{\lceil n/2 \rceil}$ palindromes of length $n$.`,
    '',
    '```mermaid',
    'flowchart LR',
    '  A[Input] --> B[Normalize] --> C{Equals reverse?}',
    '  C -->|yes| D[true]',
    '  C -->|no| E[false]',
    '```',
  ].join('\n'),
  'Second take: compare characters from both ends with two indices and stop at the middle. That avoids building a reversed copy, so it runs in **O(n)** time and **O(1)** extra space.',
];

export async function startMockOpenAI(): Promise<{ url: string; requests: unknown[]; close: () => Promise<void> }> {
  const requests: unknown[] = [];
  let n = 0;
  const server: Server = createServer((req, res) => {
    // Automatic1111-style image generation.
    if (req.method === 'POST' && req.url === '/sdapi/v1/txt2img') {
      res.writeHead(200, { 'content-type': 'application/json' });
      res.end(JSON.stringify({ images: ['iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg=='] }));
      return;
    }
    if (req.method === 'GET' && req.url === '/v1/models') {
      res.setHeader('content-type', 'application/json');
      res.end(JSON.stringify({ object: 'list', data: [{ id: 'zer0-demo', object: 'model', created: 0, owned_by: 'demo' }, { id: 'zer0-demo-2', object: 'model', created: 0, owned_by: 'demo' }] }));
      return;
    }
    if (req.method === 'POST' && req.url === '/v1/chat/completions') {
      let body = '';
      req.on('data', (c: Buffer) => (body += c.toString()));
      req.on('end', () => {
        const parsed = JSON.parse(body) as { tools?: unknown[]; messages: { role: string; content: unknown }[] };
        requests.push(parsed);
        const lastMsg = parsed.messages.at(-1)!;
        const chunkOf = (delta: object, finish: string | null = null) =>
          `data: ${JSON.stringify({ id: 'x', object: 'chat.completion.chunk', created: 0, model: 'zer0-demo', choices: [{ index: 0, delta, finish_reason: finish }] })}\n\n`;
        // Tool calling: ask for a tool on the first step, then answer from its result.
        // Tools are always offered now, so only call one when the prompt asks for it.
        const asked = JSON.stringify(lastMsg.content);
        if (parsed.tools?.length && lastMsg.role === 'user' && /calculate|run code|use mcp|in your sandbox/.test(asked)) {
          const said = asked;
          const wantsCode = said.includes('run code');
          const call = said.includes('in your sandbox') ? { name: 'sandbox_run', arguments: JSON.stringify({ command: 'cat /etc/os-release | head -1 && whoami' }) } : said.includes('use mcp') ?{ name: 'mcp_adder_add', arguments: JSON.stringify({ a: 2, b: 40 }) } : wantsCode ? { name: 'code_runner', arguments: JSON.stringify({ code: 'console.log(6 * 7)' }) } : { name: 'calculator', arguments: JSON.stringify({ expression: '6*7' }) };
          res.writeHead(200, { 'content-type': 'text/event-stream' });
          res.write(chunkOf({ tool_calls: [{ index: 0, id: 'call_1', type: 'function', function: call }] }, 'tool_calls'));
          return void res.end('data: [DONE]\n\n');
        }
        if (lastMsg.role === 'tool') {
          res.writeHead(200, { 'content-type': 'text/event-stream' });
          res.write(chunkOf({ content: `The tool returned ${String(lastMsg.content).trim()}.` }, 'stop'));
          return void res.end('data: [DONE]\n\n');
        }
        // Canvas fixtures: a page with a script (and a network attempt the sandbox must block), and selection edits.
        const said = JSON.stringify(lastMsg.content);
        const fixed = said.includes('make a page')
          ? ['Here you go:', '', '```html', '<h1 id="t">Static</h1><p id="net">checking</p>', '<script>', "document.getElementById('t').textContent = 'Rendered by JS';", "fetch('https://example.com').then(() => (document.getElementById('net').textContent = 'network reachable'), () => (document.getElementById('net').textContent = 'network blocked'));", '</script>', '```'].join('\n')
          : said.includes('Edit this part of my')
            ? ['```html', '<h1 id="t">EDITED BY ZER0BOT</h1>', '```'].join('\n')
            : null;
        const reply = fixed ?? REPLIES[n++ % REPLIES.length]!;
        res.writeHead(200, { 'content-type': 'text/event-stream', 'cache-control': 'no-cache' });
        const tokens = reply.match(/\s*\S+|\s+/g) ?? [];
        const chunk = (delta: object, finish: string | null = null) =>
          `data: ${JSON.stringify({ id: 'x', object: 'chat.completion.chunk', created: 0, model: 'zer0-demo', choices: [{ index: 0, delta, finish_reason: finish }] })}\n\n`;
        let i = 0;
        const tick = setInterval(() => {
          if (res.destroyed) return clearInterval(tick);
          if (i < tokens.length) {
            res.write(chunk({ content: tokens[i++] }));
            return;
          }
          clearInterval(tick);
          res.write(chunk({}, 'stop'));
          res.write(`data: ${JSON.stringify({ id: 'x', object: 'chat.completion.chunk', created: 0, model: 'zer0-demo', choices: [], usage: { prompt_tokens: 42, completion_tokens: tokens.length, total_tokens: 42 + tokens.length } })}\n\n`);
          res.end('data: [DONE]\n\n');
        }, 25);
      });
      return;
    }
    res.statusCode = 404;
    res.end();
  });
  await new Promise<void>((r) => server.listen(0, '127.0.0.1', r));
  const { port } = server.address() as AddressInfo;
  return { url: `http://127.0.0.1:${port}/v1`, requests, close: () => new Promise((r) => server.close(() => r())) };
}
