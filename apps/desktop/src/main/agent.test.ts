import { mkdtempSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import type { ChatProvider, UnifiedChatRequest } from '@zer0bot/core';
import { calculator, type Tool } from '@zer0bot/tools';
import type { WebContents } from 'electron';
import { respondToApproval, runAgentTurn } from './agent';
import { createAttachmentStore } from './attachments';
import { createBotService } from './bot-service';
import { openDatabase } from './db';
import { createProviderService } from './providers-service';
import { createSecretStore } from './secrets';
import { createToolHost, DEFAULT_TOOL_SETTINGS, type ToolSettings } from './tool-host';

/** A model that calls the calculator once, then answers with the tool's result. */
function setup(firstTool = 'calculator', args = '{"expression":"6*7"}') {
  const db = openDatabase(':memory:', join(import.meta.dirname, '../../drizzle'));
  const secrets = createSecretStore(db, { isAvailable: () => true, encrypt: (s) => Buffer.from(s), decrypt: (b) => b.toString() });
  const seen: UnifiedChatRequest[] = [];
  const fake: ChatProvider = {
    id: 'ollama', displayName: 'Ollama', authMethods: ['none'],
    supports: { vision: false, tools: true, reasoning: false, json: false, embeddings: false, audio: false },
    listModels: async () => [{ id: 'm', providerId: 'ollama', displayName: 'm', capabilities: { vision: false, tools: true, reasoning: false, local: true } }],
    async *streamChat(req) {
      seen.push(req);
      const result = req.messages.at(-1)?.content.find((p) => p.type === 'tool_result');
      if (!result) {
        yield { type: 'tool_call', id: 'call_1', name: firstTool, arguments: args };
        yield { type: 'finish', reason: 'tool_calls' };
      } else {
        yield { type: 'text', delta: `The answer is ${result.content}.` };
        yield { type: 'finish', reason: 'stop' };
      }
    },
  };
  const providers = createProviderService(db, secrets, [fake]);
  const bots = createBotService(db, providers, createAttachmentStore(mkdtempSync(join(tmpdir(), 'zer0bot-att-'))));
  bots.create({ name: 'Coder', color: '#7C6CF2', systemPrompt: 'You are Coder.' });
  let settings: ToolSettings = { ...DEFAULT_TOOL_SETTINGS };
  const host = createToolHost({ settings: () => settings, searchKey: () => null });
  const sent: { channel: string; payload: unknown }[] = [];
  const sender = { isDestroyed: () => false, send: (channel: string, payload: unknown) => sent.push({ channel, payload }) } as unknown as WebContents;
  const trust = (name: string) => (settings = { ...settings, trustedTools: [...settings.trustedTools, name] });
  return { bots, providers, host, sender, sent, seen, trust, settings: () => settings };
}

async function turn(ctx: ReturnType<typeof setup>, tools: Tool[]) {
  const { conversationId } = ctx.bots.open(ctx.bots.list()[0]!.id);
  const defs = tools.map(({ name, description, parameters }) => ({ name, description, parameters }));
  const prep = await ctx.bots.prepareSend({ conversationId, text: 'what is 6 times 7?', toolDefs: defs });
  const result = await runAgentTurn({
    bots: ctx.bots, providers: ctx.providers, host: ctx.host, tools, native: true, conversationId, sender: ctx.sender,
    stepLimit: 10, trust: ctx.trust, first: { ...prep, modelId: 'm' },
  });
  return { conversationId, result };
}

describe('agent turn', () => {
  it('runs a safe tool without asking, saves the step, and lets the model continue', async () => {
    const ctx = setup();
    const { conversationId, result } = await turn(ctx, [calculator as Tool]);
    expect(result.text).toBe('The answer is 42.');
    expect(ctx.seen[0]!.tools?.map((t) => t.name)).toEqual(['calculator']);
    const msgs = ctx.bots.messages(conversationId);
    expect(msgs.map((m) => m.role)).toEqual(['user', 'assistant', 'tool', 'assistant']);
    expect(msgs[1]!.content).toContainEqual({ type: 'tool_call', id: 'call_1', name: 'calculator', arguments: '{"expression":"6*7"}' });
    expect(msgs[2]!.content).toContainEqual(expect.objectContaining({ type: 'tool_result', toolCallId: 'call_1', content: '42' }));
    expect(ctx.sent.some((s) => s.channel === 'tool:approval')).toBe(false);
    expect(ctx.bots.isStreaming(conversationId)).toBe(false);
  });

  it('asks before risky tools, respects "deny" and remembers "always allow"', async () => {
    const risky: Tool = { ...(calculator as Tool), name: 'risky', title: 'Risky', risk: 'execute' };
    const answer = (decision: 'deny' | 'always') => {
      const timer = setInterval(() => {
        const ask = [...ctx.sent].reverse().find((s) => s.channel === 'tool:approval');
        if (ask) {
          clearInterval(timer);
          ctx.sent.length = 0;
          respondToApproval((ask.payload as { requestId: string }).requestId, decision);
        }
      }, 5);
    };
    const ctx = setup('risky');
    answer('deny');
    const denied = await turn(ctx, [risky]);
    expect(denied.result.text).toBe('The answer is The user declined this tool call..');
    answer('always');
    const allowed = await turn(ctx, [risky]);
    expect(allowed.result.text).toBe('The answer is 42.');
    expect(ctx.settings().trustedTools).toContain('risky');
    // Now trusted: no prompt at all.
    const third = await turn(ctx, [risky]);
    expect(third.result.text).toBe('The answer is 42.');
  });
});
