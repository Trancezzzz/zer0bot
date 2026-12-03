import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import type { ChatProvider, UnifiedChatRequest } from '@zer0bot/core';
import { mkdtempSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { createAttachmentStore } from './attachments';
import { createBotService, preview, trimHistory } from './bot-service';
import { runStream } from './chat-stream';
import { openDatabase } from './db';
import { personas } from './db/schema';
import { eq, inArray } from 'drizzle-orm';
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
  const attachments = createAttachmentStore(mkdtempSync(join(tmpdir(), 'zer0bot-att-')));
  const bots = createBotService(db, providers, attachments);
  bots.create({ name: 'Coder', color: '#7C6CF2', systemPrompt: 'You are Coder.' });
  return { db, bots, providers, seen };
}

async function send(ctx: ReturnType<typeof setup>, conversationId: string, text?: string, extra: { parentId?: string | null; replyTo?: string } = {}) {
  const prep = await ctx.bots.prepareSend({ conversationId, text, ...extra });
  await prep.run((onChunk) => runStream(ctx.providers, 's', [{ providerId: prep.providerId, request: prep.request }], null, { onChunk }));
  return prep;
}

describe('bot service', () => {
  it('removes unused starter bots from older versions, keeping ones with chats', async () => {
    const ctx = setup();
    const used = ctx.bots.create({ name: 'Old starter, used', color: '#000000', systemPrompt: 'x' });
    const unused = ctx.bots.create({ name: 'Old starter, unused', color: '#000000', systemPrompt: 'x' });
    ctx.db.update(personas).set({ builtin: true }).where(inArray(personas.id, [used.id, unused.id])).run();
    await send(ctx, ctx.bots.open(used.id).conversationId, 'hi');
    ctx.bots.tidy();
    const names = ctx.bots.list().map((b) => b.name);
    expect(names).toContain('Old starter, used');
    expect(names).not.toContain('Old starter, unused');
    expect(ctx.db.select().from(personas).where(eq(personas.builtin, true)).all()).toEqual([]);
  });

  it('stores per-bot starters and sampling, and applies them to requests', async () => {
    const ctx = setup();
    const { id } = ctx.bots.create({ name: 'Tuned', color: '#123456', systemPrompt: 'x', starters: ['Plan my week'], temperature: 0.2, maxTokens: 500 });
    ctx.bots.update({ id, temperature: 0.4 });
    expect(ctx.bots.list().find((b) => b.id === id)).toMatchObject({ starters: ['Plan my week'], temperature: 0.4, maxTokens: 500 });
    await send(ctx, ctx.bots.open(id).conversationId, 'go');
    expect(ctx.seen.at(-1)).toMatchObject({ temperature: 0.4, maxTokens: 500 });
    ctx.bots.update({ id, temperature: null });
    await send(ctx, ctx.bots.open(id).conversationId, 'again');
    expect(ctx.seen.at(-1)!.temperature).toBeUndefined();
  });

  it('per-chat settings override the bot: instructions, sampling and a message window', async () => {
    const ctx = setup();
    const { id } = ctx.bots.create({ name: 'Tuned', color: '#123456', systemPrompt: 'Bot rules.', temperature: 0.4, contextMessages: 4, think: true });
    expect(ctx.bots.list().find((b) => b.id === id)).toMatchObject({ contextMessages: 4, think: true });
    const { conversationId } = ctx.bots.open(id);
    for (const t of ['one', 'two', 'three']) await send(ctx, conversationId, t);
    expect(ctx.seen.at(-1)!.messages.map((m) => m.role)).toEqual(['user', 'assistant', 'user']); // bot window: 4, starts at a user turn
    ctx.bots.setChatSettings(conversationId, { instructions: 'Answer in French.', settings: { temperature: 1.1, contextMessages: 2, think: false } });
    ctx.bots.setChatSettings(conversationId, { settings: { maxTokens: 64 } }); // patches merge
    await send(ctx, conversationId, 'four');
    const req = ctx.seen.at(-1)!;
    expect(req).toMatchObject({ temperature: 1.1, maxTokens: 64 });
    expect(req.system).toMatch(/Bot rules\.[\s\S]*Instructions for this chat:\nAnswer in French\./);
    expect(req.messages).toHaveLength(1);
    expect(ctx.bots.conversation(conversationId)).toMatchObject({ instructions: 'Answer in French.', settings: { temperature: 1.1, maxTokens: 64, contextMessages: 2, think: false } });
  });

  it('trims history at a user turn and never splits the current one', () => {
    const rows = ['user', 'assistant', 'user', 'assistant', 'tool', 'assistant'].map((role) => ({ role }));
    expect(trimHistory(rows, null)).toBe(rows);
    expect(trimHistory(rows, 5).map((r) => r.role)).toEqual(['user', 'assistant', 'tool', 'assistant']);
    expect(trimHistory(rows, 2).map((r) => r.role)).toEqual(['user', 'assistant', 'tool', 'assistant']);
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
    expect(ctx.seen[0]!.temperature).toBeUndefined();
    expect(ctx.seen[1]!.messages.map((m) => m.role)).toEqual(['user', 'assistant', 'user']);
    const msgs = ctx.bots.messages(conversationId);
    expect(msgs.map((m) => m.role)).toEqual(['user', 'assistant', 'user', 'assistant']);
    expect(msgs[3]!.content).toEqual([{ type: 'text', text: 'echo 3' }]);
    expect(msgs[3]!.usage).toMatchObject({ inputTokens: 3, outputTokens: 2 });
    expect(ctx.bots.list().find((b) => b.id === coder.id)).toMatchObject({ lastMessage: 'echo 3', streaming: false });

    // Thumbs up/down: only on replies, with an optional note; clearing drops the note too.
    ctx.bots.setFeedback(msgs[3]!.id, -1, 'too long');
    ctx.bots.setFeedback(msgs[2]!.id, 1); // a user message: ignored
    let rated = ctx.bots.messages(conversationId);
    expect(rated[3]!.feedback).toEqual({ rating: -1, note: 'too long' });
    expect(rated[2]!.feedback).toBeUndefined();
    ctx.bots.setFeedback(msgs[3]!.id, null, 'ignored');
    rated = ctx.bots.messages(conversationId);
    expect(rated[3]!.feedback).toBeUndefined();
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

  it('regenerates and edits as branches, and switches between them', async () => {
    const ctx = setup();
    const bot = ctx.bots.list()[0]!;
    const { conversationId } = ctx.bots.open(bot.id);
    await send(ctx, conversationId, 'q1');
    await send(ctx, conversationId, 'q2');
    let msgs = ctx.bots.messages(conversationId);
    const [, a1, u2, a2] = msgs;

    // Regenerate the last reply: new assistant sibling, shown as 2/2.
    await send(ctx, conversationId, undefined, { replyTo: u2!.id });
    msgs = ctx.bots.messages(conversationId);
    expect(msgs).toHaveLength(4);
    expect(msgs[3]!.siblingIds).toEqual([a2!.id, msgs[3]!.id]);

    // Edit q2: new user sibling under a1 with its own reply.
    await send(ctx, conversationId, 'q2 edited', { parentId: a1!.id });
    msgs = ctx.bots.messages(conversationId);
    expect(msgs[2]!.content).toEqual([{ type: 'text', text: 'q2 edited' }]);
    expect(msgs[2]!.siblingIds).toHaveLength(2);
    expect(ctx.seen.at(-1)!.messages.map((m) => m.content[0]?.type === 'text' && m.content[0].text)).toEqual(['q1', 'echo 1', 'q2 edited']);

    // Switch back to the original q2 branch: follows its newest reply (the regenerated one).
    ctx.bots.switchBranch(conversationId, u2!.id);
    msgs = ctx.bots.messages(conversationId);
    expect(msgs[2]!.id).toBe(u2!.id);
    expect(msgs[3]!.siblingIds.indexOf(msgs[3]!.id)).toBe(1);

    expect(ctx.bots.conversations(bot.id)).toEqual([expect.objectContaining({ id: conversationId, title: 'q1', localOnly: true })]);
  });

  it('compares models as parallel sibling replies and keeps a leaderboard', async () => {
    const ctx = setup();
    const bot = ctx.bots.list()[0]!;
    const { conversationId } = ctx.bots.open(bot.id);
    const prep = await ctx.bots.prepareCompare({ conversationId, text: 'which is best?', models: ['ollama/tiny', 'ollama/tiny'] });
    expect(ctx.bots.isStreaming(conversationId)).toBe(true);
    await expect(ctx.bots.prepareSend({ conversationId, text: 'too soon' })).rejects.toThrow(/in progress/);
    await Promise.all(prep.runs.map((r) => r.run((onChunk) => runStream(ctx.providers, r.assistantMessageId, [{ providerId: r.providerId, request: r.request }], null, { onChunk }))));
    expect(ctx.bots.isStreaming(conversationId)).toBe(false);
    const msgs = ctx.bots.messages(conversationId);
    expect(msgs.map((m) => m.role)).toEqual(['user', 'assistant']);
    expect(msgs[1]!.siblingIds).toEqual(prep.runs.map((r) => r.assistantMessageId));
    ctx.bots.switchBranch(conversationId, prep.runs[1]!.assistantMessageId);
    expect(ctx.bots.messages(conversationId)[1]!.id).toBe(prep.runs[1]!.assistantMessageId);
    await expect(ctx.bots.prepareCompare({ conversationId, text: 'x', models: ['ollama/tiny', 'nope/model'] })).rejects.toThrow(/isn't connected/);
    expect(ctx.bots.recordPick('ollama/tiny', ['openai/gpt-5'])).toEqual({ 'ollama/tiny': { wins: 1, rounds: 1 }, 'openai/gpt-5': { wins: 0, rounds: 1 } });
  });

  it('strips markdown from sidebar previews', () => {
    const text = ['## Hi', "Here's a **bold** [link](https://x.y) and `code`:", '```ts', 'const a = 1;', '```'].join('\n');
    expect(preview([{ type: 'text', text }])).toBe("Hi Here's a bold link and code: const a = 1;");
  });
});

describe('projects, archive and search', () => {
  it('applies project instructions and default model, and unfiles chats when a project is deleted', async () => {
    const ctx = setup();
    const coder = ctx.bots.list()[0]!;
    const { conversationId } = ctx.bots.open(coder.id);
    const { id: projectId } = ctx.bots.saveProject({ name: 'Launch', instructions: 'Ship by Friday.', defaultModel: 'ollama/tiny' });
    ctx.bots.setProject(conversationId, projectId);
    const prep = await send(ctx, conversationId, 'plan it');
    expect(prep.model).toBe('ollama/tiny');
    expect(ctx.seen.at(-1)!.system).toBe('You are Coder.\n\nProject "Launch" instructions:\nShip by Friday.');
    expect(ctx.bots.conversation(conversationId)!.project).toEqual({ id: projectId, name: 'Launch', defaultModel: 'ollama/tiny' });
    expect(ctx.bots.projects()).toMatchObject([{ name: 'Launch', chatCount: 1 }]);
    expect(ctx.bots.projectChats(projectId).map((c) => c.botName)).toEqual(['Coder']);
    ctx.bots.deleteProject(projectId);
    expect(ctx.bots.conversation(conversationId)!.project).toBeNull();
    expect(ctx.bots.messages(conversationId)).toHaveLength(2);
  });

  it('archives chats and searches titles and message text across bots', async () => {
    const ctx = setup();
    const coder = ctx.bots.list()[0]!;
    const a = ctx.bots.open(coder.id).conversationId;
    await send(ctx, a, 'tune the 100% rollout');
    const b = ctx.bots.open(coder.id, true).conversationId;
    await send(ctx, b, 'something else');
    expect(ctx.bots.search('rollout').map((h) => h.id)).toEqual([a]);
    expect(ctx.bots.search('100%').map((h) => h.id)).toEqual([a]); // % is matched literally
    expect(ctx.bots.search('%').map((h) => h.id)).toEqual([a]);
    expect(ctx.bots.search('').length).toBe(2);
    ctx.bots.archiveConversation(a, true);
    expect(ctx.bots.conversations(coder.id).map((c) => c.id)).toEqual([b]);
    expect(ctx.bots.conversations(coder.id, true).map((c) => c.id)).toEqual([a]);
    expect(ctx.bots.search('rollout')).toEqual([]);
  });
});
