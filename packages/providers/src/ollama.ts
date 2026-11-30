import type { ChatProvider, Credentials, FinishReason, UnifiedChatRequest, UnifiedChunk } from '@zer0bot/core';
import { fetchWithRetry, joinUrl, ndjson } from './http';
import { enrich } from './registry';
import { errorMessage, isAbort, textOf } from './util';

export const OLLAMA_DEFAULT_URL = 'http://127.0.0.1:11434';

interface OllamaMessage {
  role: 'system' | 'user' | 'assistant' | 'tool';
  content: string;
  images?: string[];
  tool_calls?: { function: { name: string; arguments: Record<string, unknown> } }[];
  tool_name?: string;
}

interface OllamaChunk {
  message?: { content?: string; thinking?: string; tool_calls?: { function: { name: string; arguments: Record<string, unknown> } }[] };
  done?: boolean;
  done_reason?: string;
  prompt_eval_count?: number;
  eval_count?: number;
  error?: string;
}

const base = (c: Credentials) => c.baseUrl || OLLAMA_DEFAULT_URL;

export function toOllamaMessages(req: UnifiedChatRequest): OllamaMessage[] {
  const out: OllamaMessage[] = req.system ? [{ role: 'system', content: req.system }] : [];
  for (const m of req.messages) {
    if (m.role === 'tool') {
      for (const p of m.content) if (p.type === 'tool_result') out.push({ role: 'tool', content: p.content, tool_name: p.name });
      continue;
    }
    const images = m.content.flatMap((p) => (p.type === 'image' ? [p.data] : []));
    const calls = m.content.flatMap((p) => (p.type === 'tool_call' ? [{ function: { name: p.name, arguments: JSON.parse(p.arguments || '{}') as Record<string, unknown> } }] : []));
    out.push({ role: m.role, content: textOf(m), ...(images.length && { images }), ...(calls.length && { tool_calls: calls }) });
  }
  return out;
}

export const ollama: ChatProvider & {
  pull(model: string, creds: Credentials, signal?: AbortSignal): AsyncGenerator<{ status: string; completed?: number; total?: number }>;
  remove(model: string, creds: Credentials): Promise<void>;
  ping(creds: Credentials): Promise<boolean>;
} = {
  id: 'ollama',
  displayName: 'Ollama',
  authMethods: ['none', 'custom_base_url'],
  supports: { vision: true, tools: true, reasoning: true, json: true, embeddings: true, audio: false },

  async ping(creds) {
    try {
      const res = await fetch(joinUrl(base(creds), '/api/version'), { signal: AbortSignal.timeout(1500) });
      return res.ok;
    } catch {
      return false;
    }
  },

  async listModels(creds, signal) {
    const res = await fetchWithRetry(joinUrl(base(creds), '/api/tags'), { signal }, { retries: 1, timeoutMs: 5000 });
    const { models } = (await res.json()) as { models: { name: string }[] };
    return models.map((m) => enrich('ollama', m.name, {}, { local: true, tools: true }));
  },

  async embed(input, creds, model = 'nomic-embed-text') {
    const res = await fetchWithRetry(joinUrl(base(creds), '/api/embed'), {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ model, input }),
    });
    return ((await res.json()) as { embeddings: number[][] }).embeddings;
  },

  async *pull(model, creds, signal) {
    const res = await fetchWithRetry(joinUrl(base(creds), '/api/pull'), {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ model, stream: true }),
      signal,
    });
    for await (const p of ndjson<{ status: string; completed?: number; total?: number; error?: string }>(res.body!)) {
      if (p.error) throw new Error(p.error);
      yield p;
    }
  },

  async remove(model, creds) {
    await fetchWithRetry(joinUrl(base(creds), '/api/delete'), {
      method: 'DELETE',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ model }),
    });
  },

  async *streamChat(req, creds, signal): AsyncGenerator<UnifiedChunk> {
    try {
      const res = await fetchWithRetry(joinUrl(base(creds), '/api/chat'), {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        signal,
        body: JSON.stringify({
          model: req.model,
          messages: toOllamaMessages(req),
          stream: true,
          ...(req.reasoning !== undefined && { think: req.reasoning }),
          ...(req.tools?.length && { tools: req.tools.map((t) => ({ type: 'function', function: t })) }),
          options: { ...(req.temperature !== undefined && { temperature: req.temperature }), ...(req.maxTokens && { num_predict: req.maxTokens }) },
        }),
      });
      let finish: FinishReason = 'stop';
      for await (const c of ndjson<OllamaChunk>(res.body!)) {
        if (c.error) throw new Error(c.error);
        if (c.message?.thinking) yield { type: 'reasoning', delta: c.message.thinking };
        if (c.message?.content) yield { type: 'text', delta: c.message.content };
        for (const tc of c.message?.tool_calls ?? []) {
          finish = 'tool_calls';
          yield { type: 'tool_call', id: crypto.randomUUID(), name: tc.function.name, arguments: JSON.stringify(tc.function.arguments) };
        }
        if (c.done) {
          yield { type: 'usage', inputTokens: c.prompt_eval_count ?? 0, outputTokens: c.eval_count ?? 0 };
          if (c.done_reason === 'length') finish = 'length';
        }
      }
      yield { type: 'finish', reason: finish };
    } catch (err) {
      if (isAbort(err, signal)) return yield { type: 'finish', reason: 'aborted' };
      yield { type: 'error', message: errorMessage(err) };
      yield { type: 'finish', reason: 'error' };
    }
  },
};
