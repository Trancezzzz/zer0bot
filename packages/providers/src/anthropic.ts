import Anthropic from '@anthropic-ai/sdk';
import type { ChatProvider, Credentials, FinishReason, UnifiedChatRequest, UnifiedChunk } from '@zer0bot/core';
import { enrich, lookupModel } from './registry';
import { errorMessage, fileAsText, isAbort } from './util';

type Param = Anthropic.Beta.BetaMessageParam;
type Block = Anthropic.Beta.BetaContentBlockParam;

/** Models that accept server-side refusal fallbacks (beta). */
const FALLBACK_MODELS = new Set(['claude-fable-5-2', 'claude-fable-5-1', 'claude-opus-5-5', 'claude-opus-5', 'claude-sonnet-5-5']);

export function toAnthropicMessages(req: UnifiedChatRequest): Param[] {
  const out: Param[] = [];
  const push = (role: 'user' | 'assistant', blocks: Block[]) => {
    if (!blocks.length) return;
    const last = out[out.length - 1];
    if (last?.role === role && Array.isArray(last.content)) (last.content as Block[]).push(...blocks);
    else out.push({ role, content: blocks });
  };
  for (const m of req.messages) {
    const blocks: Block[] = [];
    for (const p of m.content) {
      if (p.type === 'text' && p.text) blocks.push({ type: 'text', text: p.text });
      else if (p.type === 'file') blocks.push({ type: 'text', text: fileAsText(p) });
      else if (p.type === 'image')
        blocks.push({ type: 'image', source: { type: 'base64', media_type: p.mimeType as 'image/png', data: p.data } });
      else if (p.type === 'tool_call') blocks.push({ type: 'tool_use', id: p.id, name: p.name, input: safeJson(p.arguments) });
      else if (p.type === 'tool_result')
        blocks.push({ type: 'tool_result', tool_use_id: p.toolCallId, content: p.content, is_error: p.isError });
      // Reasoning parts are not replayed: they lack the signature the API needs.
    }
    push(m.role === 'assistant' ? 'assistant' : 'user', blocks);
  }
  return out;
}

function safeJson(s: string): Record<string, unknown> {
  try {
    return JSON.parse(s) as Record<string, unknown>;
  } catch {
    return {};
  }
}

const FINISH: Record<string, FinishReason> = {
  end_turn: 'stop',
  stop_sequence: 'stop',
  pause_turn: 'stop',
  max_tokens: 'length',
  model_context_window_exceeded: 'length',
  tool_use: 'tool_calls',
  refusal: 'content_filter',
};

const client = (creds: Credentials) => {
  if (!creds.apiKey) throw new Error('Anthropic: no API key configured');
  // Explicit values only: never inherit ANTHROPIC_* env vars from the user's shell.
  return new Anthropic({ apiKey: creds.apiKey, authToken: null, baseURL: creds.baseUrl || 'https://api.anthropic.com', defaultHeaders: creds.headers, maxRetries: 3 });
};

export const anthropic: ChatProvider = {
  id: 'anthropic',
  displayName: 'Anthropic',
  authMethods: ['api_key'],
  keyUrl: 'https://platform.claude.com/settings/keys',
  supports: { vision: true, tools: true, reasoning: true, json: true, embeddings: false, audio: false },

  async listModels(creds, signal) {
    const out = [];
    for await (const m of client(creds).models.list({ limit: 100 }, { signal })) {
      out.push(enrich('anthropic', m.id, { displayName: m.display_name, contextWindow: m.max_input_tokens ?? undefined }, { vision: true, tools: true }));
    }
    return out;
  },

  async *streamChat(req, creds, signal): AsyncGenerator<UnifiedChunk> {
    const fallback = FALLBACK_MODELS.has(req.model);
    try {
      const stream = client(creds).beta.messages.stream(
        {
          model: req.model,
          max_tokens: req.maxTokens ?? lookupModel('anthropic', req.model)?.maxOutput ?? 32000,
          messages: toAnthropicMessages(req),
          ...(req.system && { system: req.system }),
          ...(req.tools?.length && {
            tools: req.tools.map((t) => ({ name: t.name, description: t.description, input_schema: t.parameters as Anthropic.Beta.BetaTool.InputSchema })),
          }),
          // Current models think adaptively by default; "Think" asks for a readable summary at higher effort.
          ...(req.reasoning && { thinking: { type: 'adaptive' as const, display: 'summarized' as const }, output_config: { effort: 'high' as const } }),
          ...(fallback && { betas: ['server-side-fallback-2026-07-01'], fallbacks: 'default' as const }),
        },
        { signal },
      );
      for await (const ev of stream) {
        if (ev.type === 'content_block_delta') {
          if (ev.delta.type === 'text_delta') yield { type: 'text', delta: ev.delta.text };
          else if (ev.delta.type === 'thinking_delta') yield { type: 'reasoning', delta: ev.delta.thinking };
        } else if (ev.type === 'content_block_start' && ev.content_block.type === 'fallback') {
          yield { type: 'notice', message: `${ev.content_block.from.model} declined; continued on ${ev.content_block.to.model}` };
        }
      }
      const msg = await stream.finalMessage();
      for (const b of msg.content) {
        if (b.type === 'tool_use') yield { type: 'tool_call', id: b.id, name: b.name, arguments: JSON.stringify(b.input) };
      }
      const u = msg.usage;
      yield {
        type: 'usage',
        inputTokens: u.input_tokens + (u.cache_read_input_tokens ?? 0) + (u.cache_creation_input_tokens ?? 0),
        outputTokens: u.output_tokens,
      };
      yield { type: 'finish', reason: FINISH[msg.stop_reason ?? 'end_turn'] ?? 'stop' };
    } catch (err) {
      if (isAbort(err, signal)) return yield { type: 'finish', reason: 'aborted' };
      yield { type: 'error', message: errorMessage(err) };
      yield { type: 'finish', reason: 'error' };
    }
  },
};
