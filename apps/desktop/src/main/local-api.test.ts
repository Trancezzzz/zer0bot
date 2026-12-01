import { join } from 'node:path';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import type { ChatProvider, UnifiedChatRequest } from '@zer0bot/core';
import { openDatabase } from './db';
import { usage } from './db/schema';
import { createLocalApi, toUnified } from './local-api';
import { createProviderService } from './providers-service';
import { createSecretStore } from './secrets';

const db = openDatabase(':memory:', join(import.meta.dirname, '../../drizzle'));
const seen: UnifiedChatRequest[] = [];
const fake: ChatProvider = {
  id: 'ollama', displayName: 'Ollama', authMethods: ['none'],
  supports: { vision: false, tools: true, reasoning: false, json: false, embeddings: false, audio: false },
  listModels: async () => [{ id: 'llama3', providerId: 'ollama', displayName: 'llama3', capabilities: { vision: false, tools: true, reasoning: false, local: true } }],
  async *streamChat(req) {
    seen.push(req);
    yield { type: 'text', delta: 'Hel' };
    yield { type: 'text', delta: 'lo' };
    yield { type: 'usage', inputTokens: 5, outputTokens: 2 };
    yield { type: 'finish', reason: 'stop' };
  },
};
const providers = createProviderService(db, createSecretStore(db, { isAvailable: () => true, encrypt: (s) => Buffer.from(s), decrypt: (b) => b.toString() }), [fake]);
let locked = false;
const api = createLocalApi({ providers, db, token: () => 'zb-test-token-123456789', locked: () => locked });
const PORT = 48_917;
const url = `http://127.0.0.1:${PORT}`;
const auth = { authorization: 'Bearer zb-test-token-123456789', 'content-type': 'application/json' };

beforeAll(() => api.start(PORT));
afterAll(() => api.stop());

describe('local API server', () => {
  it('requires the token and lists models', async () => {
    expect((await fetch(`${url}/v1/models`)).status).toBe(401);
    expect((await fetch(`${url}/v1/models`, { headers: { authorization: 'Bearer nope' } })).status).toBe(401);
    const r = (await (await fetch(`${url}/v1/models`, { headers: auth })).json()) as { data: { id: string }[] };
    expect(r.data.map((m) => m.id)).toContain('ollama/llama3');
  });

  it('pauses while zer0bot is locked', async () => {
    locked = true;
    expect((await fetch(`${url}/v1/models`, { headers: auth })).status).toBe(423);
    locked = false;
    expect((await fetch(`${url}/v1/models`, { headers: auth })).status).toBe(200);
  });

  it('answers chat completions, non-streaming and streaming, and records usage', async () => {
    const body = { model: 'llama3', messages: [{ role: 'system', content: 'Be brief' }, { role: 'user', content: 'Hi' }] };
    const r = (await (await fetch(`${url}/v1/chat/completions`, { method: 'POST', headers: auth, body: JSON.stringify(body) })).json()) as {
      choices: { message: { content: string }; finish_reason: string }[];
      usage: { total_tokens: number };
    };
    expect(r.choices[0]!.message.content).toBe('Hello');
    expect(r.usage.total_tokens).toBe(7);
    expect(seen.at(-1)!.system).toBe('Be brief');

    const s = await fetch(`${url}/v1/chat/completions`, { method: 'POST', headers: auth, body: JSON.stringify({ ...body, model: 'ollama/llama3', stream: true }) });
    expect(s.headers.get('content-type')).toBe('text/event-stream');
    const text = await s.text();
    const deltas = text.split('\n\n').filter((l) => l.startsWith('data: {')).map((l) => JSON.parse(l.slice(6)) as { choices: { delta: { content?: string }; finish_reason: string | null }[] });
    expect(deltas.map((d) => d.choices[0]?.delta.content ?? '').join('')).toBe('Hello');
    expect(deltas.at(-1)!.choices[0]!.finish_reason).toBe('stop');
    expect(text.trim().endsWith('data: [DONE]')).toBe(true);
    expect(db.select().from(usage).all()).toHaveLength(2);
  });

  it('returns OpenAI-style errors', async () => {
    const r = await fetch(`${url}/v1/chat/completions`, { method: 'POST', headers: auth, body: JSON.stringify({ model: 'nope', messages: [{ role: 'user', content: 'x' }] }) });
    expect(r.status).toBe(404);
    expect(((await r.json()) as { error: { code: string } }).error.code).toBe('model_not_found');
    expect((await fetch(`${url}/v1/chat/completions`, { method: 'POST', headers: auth, body: '{bad' })).status).toBe(400);
  });

  it('maps tool calls, tool results and images', () => {
    const req = toUnified(
      {
        messages: [
          { role: 'user', content: [{ type: 'text', text: 'look' }, { type: 'image_url', image_url: { url: 'data:image/png;base64,AAAA' } }] },
          { role: 'assistant', content: null, tool_calls: [{ id: 'c1', function: { name: 'calc', arguments: '{}' } }] },
          { role: 'tool', tool_call_id: 'c1', content: '42' },
        ],
        tools: [{ type: 'function', function: { name: 'calc', parameters: { type: 'object' } } }],
      },
      'm',
    );
    expect(req.messages[0]!.content[1]).toEqual({ type: 'image', mimeType: 'image/png', data: 'AAAA' });
    expect(req.messages[2]!.content[0]).toEqual({ type: 'tool_result', toolCallId: 'c1', name: 'calc', content: '42' });
    expect(req.tools![0]!.name).toBe('calc');
    expect(() => toUnified({ messages: [{ role: 'user', content: [{ type: 'image_url', image_url: { url: 'https://x/y.png' } }] }] }, 'm')).toThrow(/data: URLs/);
  });
});
