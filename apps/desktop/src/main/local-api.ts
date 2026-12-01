import { createServer, type IncomingMessage, type Server, type ServerResponse } from 'node:http';
import { timingSafeEqual } from 'node:crypto';
import { lookupModel, streamWithFallback } from '@zer0bot/providers';
import type { ContentPart, FinishReason, ToolDef, UnifiedChatRequest, UnifiedMessage } from '@zer0bot/core';
import type { Db } from './db';
import { usage } from './db/schema';
import type { ProviderService } from './providers-service';
import { costUsd } from '@zer0bot/core';

const MAX_BODY = 20 * 1024 * 1024;

type OpenAIContent = string | Array<{ type: string; text?: string; image_url?: { url: string } | string }> | null;
interface OpenAIMessage {
  role: 'system' | 'developer' | 'user' | 'assistant' | 'tool';
  content?: OpenAIContent;
  tool_calls?: Array<{ id: string; function: { name: string; arguments: string } }>;
  tool_call_id?: string;
  name?: string;
}
interface OpenAIRequest {
  model?: string;
  messages?: OpenAIMessage[];
  stream?: boolean;
  temperature?: number;
  max_tokens?: number;
  max_completion_tokens?: number;
  tools?: Array<{ type: string; function: { name: string; description?: string; parameters?: Record<string, unknown> } }>;
  stream_options?: { include_usage?: boolean };
}

class HttpError extends Error {
  constructor(public status: number, message: string, public code = 'invalid_request_error') {
    super(message);
  }
}

/** OpenAI chat format → unified request. Exported for tests. */
export function toUnified(body: OpenAIRequest, model: string): UnifiedChatRequest {
  if (!Array.isArray(body.messages) || !body.messages.length) throw new HttpError(400, '`messages` must be a non-empty array');
  const system: string[] = [];
  const messages: UnifiedMessage[] = [];
  const toolNames = new Map<string, string>();
  for (const m of body.messages) {
    const parts = contentParts(m.content ?? null);
    if (m.role === 'system' || m.role === 'developer') {
      system.push(parts.flatMap((p) => (p.type === 'text' ? [p.text] : [])).join('\n'));
    } else if (m.role === 'user') {
      messages.push({ role: 'user', content: parts });
    } else if (m.role === 'assistant') {
      const calls: ContentPart[] = (m.tool_calls ?? []).map((c) => {
        toolNames.set(c.id, c.function.name);
        return { type: 'tool_call', id: c.id, name: c.function.name, arguments: c.function.arguments };
      });
      messages.push({ role: 'assistant', content: [...parts, ...calls] });
    } else if (m.role === 'tool') {
      const id = String(m.tool_call_id ?? '');
      const text = parts.flatMap((p) => (p.type === 'text' ? [p.text] : [])).join('\n');
      messages.push({ role: 'tool', content: [{ type: 'tool_result', toolCallId: id, name: m.name ?? toolNames.get(id) ?? 'tool', content: text }] });
    } else throw new HttpError(400, `Unsupported role: ${String((m as { role: unknown }).role)}`);
  }
  const tools: ToolDef[] | undefined = body.tools
    ?.filter((t) => t.type === 'function')
    .map((t) => ({ name: t.function.name, description: t.function.description ?? '', parameters: t.function.parameters ?? { type: 'object', properties: {} } }));
  const maxTokens = body.max_completion_tokens ?? body.max_tokens;
  return {
    model,
    ...(system.length && { system: system.join('\n\n') }),
    messages,
    ...(tools?.length && { tools }),
    ...(typeof body.temperature === 'number' && { temperature: Math.min(2, Math.max(0, body.temperature)) }),
    ...(typeof maxTokens === 'number' && maxTokens > 0 && { maxTokens: Math.floor(maxTokens) }),
  };
}

function contentParts(c: OpenAIContent): ContentPart[] {
  if (c == null) return [];
  if (typeof c === 'string') return [{ type: 'text', text: c }];
  return c.flatMap((p): ContentPart[] => {
    if (p.type === 'text' && typeof p.text === 'string') return [{ type: 'text', text: p.text }];
    if (p.type === 'image_url') {
      const url = typeof p.image_url === 'string' ? p.image_url : p.image_url?.url;
      const m = /^data:(image\/[\w.+-]+);base64,(.+)$/s.exec(url ?? '');
      if (!m) throw new HttpError(400, 'Only base64 data: URLs are supported for images');
      return [{ type: 'image', mimeType: m[1]!, data: m[2]! }];
    }
    return [];
  });
}

const finishOf = (r: FinishReason) => (r === 'tool_calls' ? 'tool_calls' : r === 'length' ? 'length' : r === 'content_filter' ? 'content_filter' : 'stop');

/**
 * OpenAI-compatible API on 127.0.0.1 so local tools can use any model connected in zer0bot.
 * Model ids are `<provider>/<model>`. Every request needs `Authorization: Bearer <token>`;
 * CORS is never answered, so web pages can't call it.
 */
export function createLocalApi(deps: { providers: ProviderService; db: Db; token: () => string; locked?: () => boolean }) {
  let server: Server | null = null;
  let state: { running: boolean; port: number | null; error: string | null } = { running: false, port: null, error: null };

  async function modelList() {
    const groups = await Promise.all(
      deps.providers.configured().map(async (p) => {
        try {
          return (await deps.providers.models(p.id)).map((m) => ({ id: `${p.id}/${m.id}`, object: 'model', created: 0, owned_by: p.id }));
        } catch {
          return [];
        }
      }),
    );
    return groups.flat();
  }

  async function resolve(model: string): Promise<{ providerId: string; modelId: string }> {
    const slash = model.indexOf('/');
    if (slash > 0) {
      const providerId = model.slice(0, slash);
      if (deps.providers.configured().some((p) => p.id === providerId)) return { providerId, modelId: model.slice(slash + 1) };
    }
    // Bare model id: first connected provider that offers it.
    const hit = (await modelList()).find((m) => m.id.slice(m.owned_by.length + 1) === model);
    if (hit) return { providerId: hit.owned_by, modelId: model };
    throw new HttpError(404, `Model not found: ${model}. GET /v1/models lists what's available.`, 'model_not_found');
  }

  async function handle(req: IncomingMessage, res: ServerResponse) {
    const auth = /^Bearer (.+)$/.exec(req.headers.authorization ?? '')?.[1] ?? '';
    const want = Buffer.from(deps.token());
    const got = Buffer.from(auth);
    if (got.length !== want.length || !timingSafeEqual(got, want)) throw new HttpError(401, 'Missing or wrong access token', 'invalid_api_key');
    if (deps.locked?.()) throw new HttpError(423, 'zer0bot is locked. Unlock the app to use its API.', 'locked');
    const path = (req.url ?? '/').split('?')[0];

    if (req.method === 'GET' && path === '/v1/models') return json(res, 200, { object: 'list', data: await modelList() });
    if (req.method !== 'POST' || path !== '/v1/chat/completions') throw new HttpError(404, 'Not found');

    let body: OpenAIRequest;
    try {
      body = JSON.parse(await readBody(req)) as OpenAIRequest;
    } catch (err) {
      throw err instanceof HttpError ? err : new HttpError(400, 'Body must be JSON');
    }
    if (typeof body.model !== 'string' || !body.model) throw new HttpError(400, '`model` is required');
    const { providerId, modelId } = await resolve(body.model);
    const request = toUnified(body, modelId);
    const { provider, creds } = deps.providers.get(providerId);

    const ctrl = new AbortController();
    res.on('close', () => !res.writableFinished && ctrl.abort());
    const id = `chatcmpl-${crypto.randomUUID()}`;
    const created = Math.floor(Date.now() / 1000);
    const started = Date.now();
    const base = { id, created, model: body.model };
    let text = '';
    let reasoning = '';
    const calls: Array<{ id: string; type: 'function'; function: { name: string; arguments: string } }> = [];
    let finish: FinishReason = 'stop';
    let tokens: { in: number; out: number } | null = null;
    let error: string | null = null;

    const sse = (data: unknown) => res.write(`data: ${JSON.stringify(data)}\n\n`);
    if (body.stream) {
      res.writeHead(200, { 'content-type': 'text/event-stream', 'cache-control': 'no-cache', connection: 'keep-alive' });
      sse({ ...base, object: 'chat.completion.chunk', choices: [{ index: 0, delta: { role: 'assistant', content: '' }, finish_reason: null }] });
    }
    const delta = (d: Record<string, unknown>) => body.stream && sse({ ...base, object: 'chat.completion.chunk', choices: [{ index: 0, delta: d, finish_reason: null }] });

    for await (const c of streamWithFallback([{ provider, creds, req: request }], ctrl.signal)) {
      if (c.type === 'text') {
        text += c.delta;
        delta({ content: c.delta });
      } else if (c.type === 'reasoning') {
        reasoning += c.delta;
        delta({ reasoning_content: c.delta });
      } else if (c.type === 'tool_call') {
        const call = { id: c.id, type: 'function' as const, function: { name: c.name, arguments: c.arguments } };
        delta({ tool_calls: [{ index: calls.length, ...call }] });
        calls.push(call);
      } else if (c.type === 'usage') tokens = { in: c.inputTokens, out: c.outputTokens };
      else if (c.type === 'finish') finish = c.reason;
      else if (c.type === 'error') error = c.message;
    }

    if (tokens) {
      deps.db
        .insert(usage)
        .values({ providerId, modelId, inputTokens: tokens.in, outputTokens: tokens.out, costUsd: costUsd(lookupModel(providerId, modelId), tokens.in, tokens.out), latencyMs: Date.now() - started })
        .run();
    }
    const usageOut = tokens && { prompt_tokens: tokens.in, completion_tokens: tokens.out, total_tokens: tokens.in + tokens.out };
    if (body.stream) {
      if (error) sse({ error: { message: error, type: 'upstream_error' } });
      sse({ ...base, object: 'chat.completion.chunk', choices: [{ index: 0, delta: {}, finish_reason: finishOf(finish) }] });
      if (body.stream_options?.include_usage && usageOut) sse({ ...base, object: 'chat.completion.chunk', choices: [], usage: usageOut });
      res.end('data: [DONE]\n\n');
      return;
    }
    if (error && !text && !calls.length) throw new HttpError(502, error, 'upstream_error');
    json(res, 200, {
      ...base,
      object: 'chat.completion',
      choices: [{ index: 0, message: { role: 'assistant', content: text || null, ...(reasoning && { reasoning_content: reasoning }), ...(calls.length && { tool_calls: calls }) }, finish_reason: finishOf(finish) }],
      ...(usageOut && { usage: usageOut }),
    });
  }

  return {
    status: () => state,
    async start(port: number): Promise<void> {
      await this.stop();
      const s = createServer((req, res) => {
        handle(req, res).catch((err: unknown) => {
          const e = err instanceof HttpError ? err : new HttpError(500, err instanceof Error ? err.message : String(err), 'server_error');
          if (res.headersSent) return res.end();
          json(res, e.status, { error: { message: e.message, type: e.code, code: e.code } });
        });
      });
      await new Promise<void>((ok) => {
        s.once('error', (err: NodeJS.ErrnoException) => {
          state = { running: false, port, error: err.code === 'EADDRINUSE' ? `Port ${port} is already in use.` : err.message };
          ok();
        });
        s.listen(port, '127.0.0.1', () => {
          server = s;
          state = { running: true, port, error: null };
          ok();
        });
      });
    },
    async stop(): Promise<void> {
      const s = server;
      server = null;
      state = { ...state, running: false };
      if (s) await new Promise<void>((ok) => s.close(() => ok()));
    },
  };
}

function json(res: ServerResponse, status: number, body: unknown) {
  res.writeHead(status, { 'content-type': 'application/json' });
  res.end(JSON.stringify(body));
}

function readBody(req: IncomingMessage): Promise<string> {
  return new Promise((ok, fail) => {
    const chunks: Buffer[] = [];
    let size = 0;
    req.on('data', (c: Buffer) => {
      size += c.length;
      if (size > MAX_BODY) {
        fail(new HttpError(413, 'Request body too large'));
        req.destroy();
      } else chunks.push(c);
    });
    req.on('end', () => ok(Buffer.concat(chunks).toString('utf8')));
    req.on('error', fail);
  });
}
