import { http, HttpResponse } from 'msw';
import { setupServer } from 'msw/node';
import { afterAll, afterEach, beforeAll, describe, expect, it } from 'vitest';
import type { UnifiedChatRequest } from '@zer0bot/core';
import { anthropic, toAnthropicMessages } from './anthropic';
import { streamWithFallback } from './fallback';
import { fetchWithRetry, HttpError, sse } from './http';
import { ollama } from './ollama';
import { createOpenAICompatible } from './openai-compatible';
import { collect, ndjsonResponse, sseResponse, textFrom } from './test-helpers';

const server = setupServer();
beforeAll(() => server.listen({ onUnhandledFrame: 'error' }));
afterEach(() => server.resetHandlers());
afterAll(() => server.close());

const req: UnifiedChatRequest = {
  model: 'm',
  system: 'be brief',
  messages: [{ role: 'user', content: [{ type: 'text', text: 'hi' }] }],
};
const signal = () => new AbortController().signal;

describe('openai-compatible', () => {
  const p = createOpenAICompatible({ id: 'openai', displayName: 'OpenAI', defaultBaseUrl: 'https://api.test/v1', openaiNative: true });

  it('streams text, reasoning, tool calls and usage', async () => {
    let body: Record<string, unknown> = {};
    server.use(
      http.post('https://api.test/v1/chat/completions', async ({ request }) => {
        body = (await request.json()) as Record<string, unknown>;
        expect(request.headers.get('authorization')).toBe('Bearer sk-test');
        const c = (delta: object, finish: string | null = null) => ({
          data: { id: '1', object: 'chat.completion.chunk', created: 0, model: 'm', choices: [{ index: 0, delta, finish_reason: finish }] },
        });
        return sseResponse([
          c({ reasoning_content: 'hmm' }),
          c({ content: 'Hel' }),
          c({ content: 'lo' }),
          c({ tool_calls: [{ index: 0, id: 'call_1', type: 'function', function: { name: 'calc', arguments: '{"a"' } }] }),
          c({ tool_calls: [{ index: 0, function: { arguments: ':1}' } }] }, 'tool_calls'),
          { data: { id: '1', object: 'chat.completion.chunk', created: 0, model: 'm', choices: [], usage: { prompt_tokens: 5, completion_tokens: 7, total_tokens: 12 } } },
          { data: '[DONE]' },
        ]);
      }),
    );
    const chunks = await collect(p.streamChat({ ...req, maxTokens: 50, reasoning: true }, { apiKey: 'sk-test' }, signal()));
    expect(textFrom(chunks)).toBe('Hello');
    expect(chunks).toContainEqual({ type: 'reasoning', delta: 'hmm' });
    expect(chunks).toContainEqual({ type: 'tool_call', id: 'call_1', name: 'calc', arguments: '{"a":1}' });
    expect(chunks).toContainEqual({ type: 'usage', inputTokens: 5, outputTokens: 7 });
    expect(chunks.at(-1)).toEqual({ type: 'finish', reason: 'tool_calls' });
    expect(body).toMatchObject({
      model: 'm',
      max_completion_tokens: 50,
      reasoning_effort: 'high',
      messages: [{ role: 'system', content: 'be brief' }, { role: 'user', content: 'hi' }],
    });
  });

  it('reports HTTP errors as error chunks', async () => {
    server.use(http.post('https://api.test/v1/chat/completions', () => HttpResponse.json({ error: { message: 'bad key' } }, { status: 401 })));
    const chunks = await collect(p.streamChat(req, { apiKey: 'x' }, signal()));
    expect(chunks.find((c) => c.type === 'error')).toBeTruthy();
    expect(chunks.at(-1)).toEqual({ type: 'finish', reason: 'error' });
  });

  it('lists models enriched from the registry', async () => {
    server.use(
      http.get('https://api.test/v1/models', () =>
        HttpResponse.json({ object: 'list', data: [{ id: 'gpt-5', object: 'model', created: 0, owned_by: 'x' }, { id: 'weird', object: 'model', created: 0, owned_by: 'x' }] }),
      ),
    );
    const models = await p.listModels({ apiKey: 'x' });
    expect(models.find((m) => m.id === 'gpt-5')?.pricing).toBeDefined();
    expect(models.find((m) => m.id === 'weird')?.displayName).toBe('weird');
  });
});

describe('perplexity + azure', () => {
  it('turns Perplexity citations into citation chunks (once each)', async () => {
    const pplx = createOpenAICompatible({ id: 'perplexity', displayName: 'Perplexity', defaultBaseUrl: 'https://pplx.test' });
    server.use(
      http.post('https://pplx.test/chat/completions', () => {
        const c = (delta: object, extra: object = {}) => ({ data: { id: '1', object: 'chat.completion.chunk', created: 0, model: 'sonar', choices: [{ index: 0, delta, finish_reason: null }], ...extra } });
        return sseResponse([c({ content: 'Paris [1]' }, { citations: ['https://a.example'] }), c({ content: '.' }, { citations: ['https://a.example', 'https://b.example'] }), { data: '[DONE]' }]);
      }),
    );
    const chunks = await collect(pplx.streamChat({ ...req, model: 'sonar' }, { apiKey: 'k' }, signal()));
    expect(chunks.filter((c) => c.type === 'citation')).toEqual([
      { type: 'citation', url: 'https://a.example', title: undefined },
      { type: 'citation', url: 'https://b.example', title: undefined },
    ]);
  });

  it('calls Azure deployments with api-key auth and api-version', async () => {
    const azure = createOpenAICompatible({ id: 'azure', displayName: 'Azure OpenAI', azure: true });
    let url = '';
    let key: string | null = null;
    server.use(
      http.post('https://res.openai.azure.com/openai/deployments/:dep/chat/completions', ({ request }) => {
        url = request.url;
        key = request.headers.get('api-key');
        return sseResponse([{ data: { id: '1', object: 'chat.completion.chunk', created: 0, model: 'x', choices: [{ index: 0, delta: { content: 'hi' }, finish_reason: 'stop' }] } }, { data: '[DONE]' }]);
      }),
    );
    const chunks = await collect(azure.streamChat({ ...req, model: 'my-gpt4o' }, { apiKey: 'az-key', baseUrl: 'https://res.openai.azure.com' }, signal()));
    expect(textFrom(chunks)).toBe('hi');
    expect(url).toContain('/openai/deployments/my-gpt4o/chat/completions?api-version=');
    expect(key).toBe('az-key');
  });
});

describe('anthropic', () => {
  it('streams text, thinking, tool use, usage and stop reason', async () => {
    let body: Record<string, unknown> = {};
    server.use(
      http.post('https://api.anthropic.com/v1/messages', async ({ request }) => {
        body = (await request.json()) as Record<string, unknown>;
        expect(request.headers.get('x-api-key') ?? request.headers.get('authorization')).toMatch(/sk-ant-test$/);
        const msg = { id: 'msg_1', type: 'message', role: 'assistant', model: 'claude-opus-5-5', content: [], stop_reason: null, stop_sequence: null, usage: { input_tokens: 10, output_tokens: 0 } };
        const ev = (data: { type: string } & Record<string, unknown>) => ({ event: data.type, data });
        return sseResponse([
          ev({ type: 'message_start', message: msg }),
          ev({ type: 'content_block_start', index: 0, content_block: { type: 'thinking', thinking: '', signature: '' } }),
          ev({ type: 'content_block_delta', index: 0, delta: { type: 'thinking_delta', thinking: 'plan' } }),
          ev({ type: 'content_block_stop', index: 0 }),
          ev({ type: 'content_block_start', index: 1, content_block: { type: 'text', text: '' } }),
          ev({ type: 'content_block_delta', index: 1, delta: { type: 'text_delta', text: 'Hi there' } }),
          ev({ type: 'content_block_stop', index: 1 }),
          ev({ type: 'content_block_start', index: 2, content_block: { type: 'tool_use', id: 'tu_1', name: 'calc', input: {} } }),
          ev({ type: 'content_block_delta', index: 2, delta: { type: 'input_json_delta', partial_json: '{"a":1}' } }),
          ev({ type: 'content_block_stop', index: 2 }),
          ev({ type: 'message_delta', delta: { stop_reason: 'tool_use', stop_sequence: null }, usage: { output_tokens: 20 } }),
          ev({ type: 'message_stop' }),
        ]);
      }),
    );
    const chunks = await collect(anthropic.streamChat({ ...req, model: 'claude-opus-5-5', reasoning: true }, { apiKey: 'sk-ant-test' }, signal()));
    expect(textFrom(chunks)).toBe('Hi there');
    expect(chunks).toContainEqual({ type: 'reasoning', delta: 'plan' });
    expect(chunks).toContainEqual({ type: 'tool_call', id: 'tu_1', name: 'calc', arguments: '{"a":1}' });
    expect(chunks).toContainEqual({ type: 'usage', inputTokens: 10, outputTokens: 20 });
    expect(chunks.at(-1)).toEqual({ type: 'finish', reason: 'tool_calls' });
    expect(body).toMatchObject({ system: 'be brief', max_tokens: 128000, thinking: { type: 'adaptive', display: 'summarized' }, fallbacks: 'default' });
    expect(body).not.toHaveProperty('temperature');
  });

  it('maps tool calls/results and drops unsigned reasoning', () => {
    const msgs = toAnthropicMessages({
      model: 'x',
      messages: [
        { role: 'user', content: [{ type: 'text', text: 'q' }] },
        { role: 'assistant', content: [{ type: 'reasoning', text: 'r' }, { type: 'tool_call', id: 't', name: 'calc', arguments: '{"a":1}' }] },
        { role: 'tool', content: [{ type: 'tool_result', toolCallId: 't', name: 'calc', content: '1' }] },
      ],
    });
    expect(msgs).toEqual([
      { role: 'user', content: [{ type: 'text', text: 'q' }] },
      { role: 'assistant', content: [{ type: 'tool_use', id: 't', name: 'calc', input: { a: 1 } }] },
      { role: 'user', content: [{ type: 'tool_result', tool_use_id: 't', content: '1', is_error: undefined }] },
    ]);
  });
});

describe('ollama', () => {
  it('streams NDJSON chat with thinking and usage', async () => {
    server.use(
      http.post('http://127.0.0.1:11434/api/chat', () =>
        ndjsonResponse([
          { message: { role: 'assistant', content: '', thinking: 'mm' }, done: false },
          { message: { role: 'assistant', content: 'Yo' }, done: false },
          { message: { role: 'assistant', content: '' }, done: true, done_reason: 'stop', prompt_eval_count: 3, eval_count: 2 },
        ]),
      ),
    );
    const chunks = await collect(ollama.streamChat(req, {}, signal()));
    expect(textFrom(chunks)).toBe('Yo');
    expect(chunks).toContainEqual({ type: 'reasoning', delta: 'mm' });
    expect(chunks).toContainEqual({ type: 'usage', inputTokens: 3, outputTokens: 2 });
  });

  it('lists local models and reports pull progress', async () => {
    server.use(
      http.get('http://127.0.0.1:11434/api/tags', () => HttpResponse.json({ models: [{ name: 'llama3.2:3b' }] })),
      http.post('http://127.0.0.1:11434/api/pull', () => ndjsonResponse([{ status: 'pulling', completed: 1, total: 2 }, { status: 'success' }])),
    );
    const models = await ollama.listModels({});
    expect(models[0]).toMatchObject({ id: 'llama3.2:3b', capabilities: { local: true } });
    const progress = [];
    for await (const p of ollama.pull('llama3.2:3b', {})) progress.push(p.status);
    expect(progress).toEqual(['pulling', 'success']);
  });
});

describe('fetchWithRetry', () => {
  it('retries 429 honouring Retry-After then succeeds', async () => {
    let n = 0;
    server.use(http.get('https://r.test/x', () => (++n < 3 ? new HttpResponse('slow down', { status: 429, headers: { 'retry-after': '0' } }) : HttpResponse.text('ok'))));
    const res = await fetchWithRetry('https://r.test/x', {}, { baseDelayMs: 1 });
    expect(await res.text()).toBe('ok');
    expect(n).toBe(3);
  });

  it('does not retry 400', async () => {
    let n = 0;
    server.use(http.get('https://r.test/y', () => (n++, HttpResponse.json({ error: { message: 'nope' } }, { status: 400 }))));
    await expect(fetchWithRetry('https://r.test/y', {}, { baseDelayMs: 1 })).rejects.toThrow(HttpError);
    expect(n).toBe(1);
  });
});

describe('sse parser', () => {
  it('handles chunk boundaries and CRLF', async () => {
    const enc = new TextEncoder();
    const body = new ReadableStream<Uint8Array>({
      start(c) {
        c.enqueue(enc.encode('event: a\r\nda'));
        c.enqueue(enc.encode('ta: 1\r\n\r\ndata: 2\n\n'));
        c.close();
      },
    });
    const out = [];
    for await (const e of sse(body)) out.push(e);
    expect(out).toEqual([{ event: 'a', data: '1' }, { event: 'message', data: '2' }]);
  });
});

describe('streamWithFallback', () => {
  it('falls back when the first model fails before output', async () => {
    server.use(
      http.post('https://a.test/v1/chat/completions', () => HttpResponse.json({ error: { message: 'down' } }, { status: 400 })),
      http.post('http://127.0.0.1:11434/api/chat', () => ndjsonResponse([{ message: { content: 'backup' }, done: true }])),
    );
    const a = createOpenAICompatible({ id: 'a', displayName: 'A', defaultBaseUrl: 'https://a.test/v1' });
    const chunks = await collect(streamWithFallback([{ provider: a, creds: {}, req }, { provider: ollama, creds: {}, req }], signal()));
    expect(chunks.some((c) => c.type === 'notice')).toBe(true);
    expect(textFrom(chunks)).toBe('backup');
    expect(chunks.some((c) => c.type === 'error')).toBe(false);
  });
});
