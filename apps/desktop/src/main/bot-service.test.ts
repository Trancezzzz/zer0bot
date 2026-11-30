import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import type { ChatProvider, UnifiedChatRequest } from '@zer0bot/core';
import { createBotService } from './bot-service';
import { runStream } from './chat-stream';
import { openDatabase } from './db';
import { createProviderService } from './providers-service';
import { createSecretStore } from './secrets';

function setup() {
  const db = openDatabase(':memory:', join(import.meta.dirname, '../../drizzle'));
  const secrets = createSecretStore(db, { isAvailable: () => true, encrypt: (s) => Buffer.from(s), decrypt: (b) => b.toString() });
  const seen: UnifiedChatRequest[] = [];
  const fake: ChatProvider = {
    id: 'ollama', displayName: 'Ollama', authMethods: ['none'],
    supports: { vision: false, tools: false, reasoning: false, json: false, embeddings: false, audio: false },
    listModels: async () => [{ id: 'tiny', providerId: 'ollama', displayName: 'tiny', capabilities: { vision: false, tools: false, reasoning: false, local: true } }],
    async *streamChat(req) {
      seen.push(req);
      yield { type: 'text', delta: `echo ${req.messages.length}` };
      yield { type: 'usage', inputTokens: 3, outputTokens: 2 };
      yield { type: 'finish', reason: 'stop' };
    },
  };
  const providers = createProviderService(db, secrets, [fake]);
  const bots = createBotService(db, providers);
  bots.seed();
  return { bots, providers, seen };
}

async function send(ctx: ReturnType<typeof setup>, conversationId: string, text: string) {
  const prep = await ctx.bots.prepareSend({ conversationId, text });
  await prep.run((onChunk) => runStream(ctx.providers, 's', [{ providerId: prep.providerId, request: prep.request }], null, onChunk));
  return prep;
}

describe('bot service', () => {
  it('seeds starter bots once, zer0bot first and pinned', () => {
    const ctx = setup();
    ctx.bots.seed();
    const list = ctx.bots.list();
    expect(list.map((b) => b.name)).toEqual(['zer0bot', 'Coder', 'Writer', 'Tutor', 'Analyst', 'Translator']);
    expect(list[0]).toMatchObject({ pinned: true, builtin: true, conversationId: null });
  });

  it('sends, persists the reply, replays history and updates the preview', async () => {
    const ctx = setup();
    const coder = ctx.bots.list().find((b) => b.name === 'Coder')!;
    const { conversationId } = ctx.bots.open(coder.id);
    expect(ctx.bots.open(coder.id).conversationId).toBe(conversationId);

    const first = await send(ctx, conversationId, 'hello');
    expect(first.model).toBe('ollama/tiny');
    await send(ctx, conversationId, 'again');

    expect(ctx.seen[0]!.system).toContain('You are Coder');
    expect(ctx.seen[1]!.messages.map((m) => m.role)).toEqual(['user', 'assistant', 'user']);
    const msgs = ctx.bots.messages(conversationId);
    expect(msgs.map((m) => m.role)).toEqual(['user', 'assistant', 'user', 'assistant']);
    expect(msgs[3]!.content).toEqual([{ type: 'text', text: 'echo 3' }]);
    expect(msgs[3]!.usage).toMatchObject({ inputTokens: 3, outputTokens: 2 });
    expect(ctx.bots.list().find((b) => b.id === coder.id)).toMatchObject({ lastMessage: 'echo 3', streaming: false });
  });

  it('creates, updates and deletes custom bots with their chats', async () => {
    const ctx = setup();
    const { id } = ctx.bots.create({ name: 'Inbox', color: '#123456', systemPrompt: 'triage' });
    ctx.bots.update({ id, pinned: true });
    expect(ctx.bots.list().at(-1)).toMatchObject({ name: 'Inbox', pinned: true });
    const { conversationId } = ctx.bots.open(id);
    await send(ctx, conversationId, 'x');
    ctx.bots.delete(id);
    expect(ctx.bots.list().some((b) => b.id === id)).toBe(false);
    expect(ctx.bots.messages(conversationId)).toEqual([]);
  });
});
