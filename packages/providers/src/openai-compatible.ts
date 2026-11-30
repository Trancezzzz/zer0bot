import OpenAI, { AzureOpenAI } from 'openai';
import type { ChatCompletionChunk, ChatCompletionMessageParam, ChatCompletionContentPart } from 'openai/resources/chat/completions';
import type { ChatProvider, Credentials, FinishReason, ModelCapabilities, UnifiedChatRequest, UnifiedChunk } from '@zer0bot/core';
import { enrich } from './registry';
import { errorMessage, fileAsText, isAbort, textOf } from './util';

export interface OpenAICompatibleOptions {
  id: string;
  displayName: string;
  defaultBaseUrl?: string;
  keyUrl?: string;
  /** Runs on this machine: no key needed, models count as local. */
  local?: boolean;
  /** Official OpenAI semantics: max_completion_tokens and reasoning_effort. */
  openaiNative?: boolean;
  /** Azure OpenAI: base URL is the resource endpoint, model ids are deployment names. */
  azure?: boolean;
  /** Supports official OAuth sign-in (OpenRouter PKCE). */
  oauth?: boolean;
  /** Extra headers every request carries (e.g. OpenRouter app attribution). */
  headers?: Record<string, string>;
}

/** Azure data-plane API version (GA). */
export const AZURE_API_VERSION = '2024-10-21';

export function toOpenAIMessages(req: UnifiedChatRequest): ChatCompletionMessageParam[] {
  const out: ChatCompletionMessageParam[] = [];
  if (req.system) out.push({ role: 'system', content: req.system });
  for (const m of req.messages) {
    if (m.role === 'user') {
      const parts: ChatCompletionContentPart[] = [];
      for (const p of m.content) {
        if (p.type === 'text') parts.push({ type: 'text', text: p.text });
        else if (p.type === 'file') parts.push({ type: 'text', text: fileAsText(p) });
        else if (p.type === 'image') parts.push({ type: 'image_url', image_url: { url: `data:${p.mimeType};base64,${p.data}` } });
      }
      out.push({ role: 'user', content: parts.every((p) => p.type === 'text') ? parts.map((p) => p.text).join('\n\n') : parts });
    } else if (m.role === 'assistant') {
      const calls = m.content.flatMap((p) => (p.type === 'tool_call' ? [p] : []));
      out.push({
        role: 'assistant',
        content: textOf(m) || null,
        ...(calls.length && {
          tool_calls: calls.map((c) => ({ id: c.id, type: 'function' as const, function: { name: c.name, arguments: c.arguments } })),
        }),
      });
    } else {
      for (const p of m.content) {
        if (p.type === 'tool_result') out.push({ role: 'tool', tool_call_id: p.toolCallId, content: p.content });
      }
    }
  }
  return out;
}

const FINISH: Record<string, FinishReason> = { stop: 'stop', length: 'length', tool_calls: 'tool_calls', function_call: 'tool_calls', content_filter: 'content_filter' };

export function createOpenAICompatible(opts: OpenAICompatibleOptions): ChatProvider {
  const client = (creds: Credentials) => {
    const baseURL = creds.baseUrl || opts.defaultBaseUrl;
    if (!baseURL) throw new Error(`${opts.displayName}: no base URL configured`);
    const defaultHeaders = { ...opts.headers, ...creds.headers };
    if (opts.azure) {
      if (!creds.apiKey) throw new Error('Azure OpenAI: add your API key');
      return new AzureOpenAI({ endpoint: baseURL, apiKey: creds.apiKey, apiVersion: AZURE_API_VERSION, defaultHeaders, maxRetries: 3, timeout: 120_000 });
    }
    return new OpenAI({
      baseURL,
      apiKey: creds.apiKey || 'not-needed', // local servers ignore it; the SDK requires a value
      organization: null, // never inherit OPENAI_* env vars
      project: null,
      defaultHeaders,
      maxRetries: 3,
      timeout: 120_000,
    });
  };
  const defaults: Partial<ModelCapabilities> = opts.local ? { local: true } : {};

  return {
    id: opts.id,
    displayName: opts.displayName,
    authMethods: opts.local ? ['none', 'custom_base_url'] : opts.defaultBaseUrl ? ['api_key', ...(opts.oauth ? ['oauth' as const] : [])] : ['api_key', 'custom_base_url'],
    keyUrl: opts.keyUrl,
    supports: { vision: true, tools: true, reasoning: true, json: true, embeddings: true, audio: false },

    async listModels(creds, signal) {
      if (opts.azure) throw new Error('Azure OpenAI: list your deployment names in Settings → Providers → Models');
      // Local servers are either up or not: fail fast instead of retrying with backoff.
      const list = await client(creds).models.list({ signal, maxRetries: opts.local ? 0 : 2, timeout: opts.local ? 3000 : 15_000 });
      const out = [];
      for await (const m of list) out.push(enrich(opts.id, m.id, {}, defaults));
      return out.sort((a, b) => a.id.localeCompare(b.id));
    },

    async embed(input, creds, model = 'text-embedding-3-small') {
      const res = await client(creds).embeddings.create({ model, input });
      return res.data.map((d) => d.embedding);
    },

    async *streamChat(req, creds, signal): AsyncGenerator<UnifiedChunk> {
      const calls = new Map<number, { id: string; name: string; arguments: string }>();
      const cited = new Set<string>();
      let finish: FinishReason = 'stop';
      try {
        const stream = await client(creds).chat.completions.create(
          {
            model: req.model,
            messages: toOpenAIMessages(req),
            stream: true,
            stream_options: { include_usage: true },
            ...(req.tools?.length && {
              tools: req.tools.map((t) => ({ type: 'function' as const, function: { name: t.name, description: t.description, parameters: t.parameters } })),
            }),
            ...(req.temperature !== undefined && { temperature: req.temperature }),
            ...(req.maxTokens && (opts.openaiNative ? { max_completion_tokens: req.maxTokens } : { max_tokens: req.maxTokens })),
            ...(opts.openaiNative && req.reasoning && { reasoning_effort: 'high' as const }),
          },
          { signal },
        );
        for await (const chunk of stream as AsyncIterable<ChatCompletionChunk>) {
          if (chunk.usage) yield { type: 'usage', inputTokens: chunk.usage.prompt_tokens, outputTokens: chunk.usage.completion_tokens };
          // Perplexity sends sources as a top-level `citations` (or `search_results`) array.
          const extra = chunk as typeof chunk & { citations?: string[]; search_results?: { url: string; title?: string }[] };
          for (const c of [...(extra.citations ?? []).map((url) => ({ url, title: undefined })), ...(extra.search_results ?? [])]) {
            if (c.url && !cited.has(c.url)) {
              cited.add(c.url);
              yield { type: 'citation', url: c.url, title: c.title };
            }
          }
          const choice = chunk.choices[0];
          if (!choice) continue;
          // DeepSeek, vLLM, LM Studio etc. stream reasoning in a non-standard field.
          const delta = choice.delta as typeof choice.delta & { reasoning_content?: string; reasoning?: string };
          const reasoning = delta.reasoning_content ?? delta.reasoning;
          if (reasoning) yield { type: 'reasoning', delta: reasoning };
          if (delta.content) yield { type: 'text', delta: delta.content };
          for (const tc of delta.tool_calls ?? []) {
            const cur = calls.get(tc.index) ?? { id: '', name: '', arguments: '' };
            if (tc.id) cur.id = tc.id;
            if (tc.function?.name) cur.name += tc.function.name;
            if (tc.function?.arguments) cur.arguments += tc.function.arguments;
            calls.set(tc.index, cur);
          }
          if (choice.finish_reason) finish = FINISH[choice.finish_reason] ?? 'stop';
        }
        for (const c of calls.values()) yield { type: 'tool_call', id: c.id || crypto.randomUUID(), name: c.name, arguments: c.arguments || '{}' };
        yield { type: 'finish', reason: finish };
      } catch (err) {
        if (isAbort(err, signal)) return yield { type: 'finish', reason: 'aborted' };
        yield { type: 'error', message: errorMessage(err) };
        yield { type: 'finish', reason: 'error' };
      }
    },
  };
}
