import { and, asc, desc, eq, inArray } from 'drizzle-orm';
import {
  costUsd,
  parseModelRef,
  STARTER_BOTS,
  toModelRef,
  type BotInput,
  type BotSummary,
  type ContentPart,
  type StoredMessage,
  type StoredPart,
  type UnifiedChunk,
  type UnifiedMessage,
} from '@zer0bot/core';
import { lookupModel } from '@zer0bot/providers';
import type { Db } from './db';
import { conversations, messages, personas, settings, usage } from './db/schema';
import type { ProviderService } from './providers-service';

const REQUEST_PARTS = new Set(['text', 'image', 'file', 'reasoning', 'tool_call', 'tool_result', 'citation']);
const preview = (parts: StoredPart[]) =>
  parts.map((p) => (p.type === 'text' ? p.text : p.type === 'error' ? `⚠ ${p.message}` : '')).join(' ').replace(/\s+/g, ' ').trim().slice(0, 140);

export function createBotService(db: Db, providers: ProviderService) {
  const streaming = new Set<string>(); // conversation ids with a reply in flight

  const getSetting = <T>(key: string): T | null =>
    (db.select().from(settings).where(eq(settings.key, key)).get()?.value as T | undefined) ?? null;

  function seed() {
    if (db.select({ id: personas.id }).from(personas).limit(1).get()) return;
    STARTER_BOTS.forEach((b, sort) => db.insert(personas).values({ ...b, sort }).run());
  }

  /** Walks parent links from `leafId` to the root. */
  function branch(leafId: string | null): (typeof messages.$inferSelect)[] {
    const out: (typeof messages.$inferSelect)[] = [];
    let cur = leafId;
    while (cur) {
      const m = db.select().from(messages).where(eq(messages.id, cur)).get();
      if (!m) break;
      out.push(m);
      cur = m.parentId;
    }
    return out.reverse();
  }

  function latestConversation(botId: string) {
    return db
      .select()
      .from(conversations)
      .where(and(eq(conversations.personaId, botId), eq(conversations.archived, false)))
      .orderBy(desc(conversations.updatedAt))
      .get();
  }

  /** First configured model: bot default, then app default, then anything available. */
  async function resolveModel(explicit: string | undefined, botDefault: string | null): Promise<string> {
    for (const ref of [explicit, botDefault, getSetting<string>('defaultModel')]) {
      const parsed = ref && parseModelRef(ref);
      if (parsed && providers.configured().some((p) => p.id === parsed.providerId)) return ref;
    }
    for (const p of providers.configured()) {
      const models = await providers.models(p.id).catch(() => []);
      if (models[0]) return toModelRef(p.id, models[0].id);
    }
    throw new Error('No model available. Add an API key or start a local model in Settings → Providers.');
  }

  const service = {
    seed,
    isStreaming: (conversationId: string) => streaming.has(conversationId),

    list(): BotSummary[] {
      return db
        .select()
        .from(personas)
        .orderBy(asc(personas.sort), asc(personas.createdAt))
        .all()
        .map((p) => {
          const conv = latestConversation(p.id);
          const last = conv ? branch(conv.activeLeafId).at(-1) : undefined;
          return {
            id: p.id,
            name: p.name,
            avatar: p.avatar,
            color: p.color,
            systemPrompt: p.systemPrompt,
            defaultModel: p.defaultModel,
            pinned: p.pinned,
            builtin: p.builtin,
            conversationId: conv?.id ?? null,
            lastMessage: last ? preview(last.content as StoredPart[]) || null : null,
            lastAt: (last?.createdAt ?? conv?.updatedAt)?.getTime() ?? null,
            streaming: conv ? streaming.has(conv.id) : false,
          };
        });
    },

    create(input: BotInput): { id: string } {
      const sort = db.select({ s: personas.sort }).from(personas).orderBy(desc(personas.sort)).get()?.s ?? 0;
      return db.insert(personas).values({ ...input, sort: sort + 1 }).returning({ id: personas.id }).get();
    },

    update({ id, ...patch }: Partial<BotInput> & { id: string }) {
      db.update(personas).set({ ...patch, updatedAt: new Date() }).where(eq(personas.id, id)).run();
    },

    delete(id: string) {
      const convIds = db.select({ id: conversations.id }).from(conversations).where(eq(conversations.personaId, id)).all().map((c) => c.id);
      if (convIds.length) db.delete(conversations).where(inArray(conversations.id, convIds)).run();
      db.delete(personas).where(eq(personas.id, id)).run();
    },

    open(botId: string, fresh = false): { conversationId: string } {
      const bot = db.select().from(personas).where(eq(personas.id, botId)).get();
      if (!bot) throw new Error('Bot not found');
      const existing = fresh ? undefined : latestConversation(botId);
      if (existing) return { conversationId: existing.id };
      const conv = db.insert(conversations).values({ personaId: botId, title: bot.name }).returning().get();
      return { conversationId: conv.id };
    },

    messages(conversationId: string): StoredMessage[] {
      const conv = db.select().from(conversations).where(eq(conversations.id, conversationId)).get();
      if (!conv) return [];
      const path = branch(conv.activeLeafId);
      const usageRows = path.length
        ? db.select().from(usage).where(inArray(usage.messageId, path.map((m) => m.id))).all()
        : [];
      const usageBy = new Map(usageRows.map((u) => [u.messageId, u]));
      return path.map((m) => {
        const u = usageBy.get(m.id);
        return {
          id: m.id,
          parentId: m.parentId,
          role: m.role === 'system' ? 'user' : m.role,
          content: m.content as StoredPart[],
          providerId: m.providerId,
          modelId: m.modelId,
          finishReason: m.finishReason,
          createdAt: m.createdAt.getTime(),
          ...(u && { usage: { inputTokens: u.inputTokens, outputTokens: u.outputTokens, costUsd: u.costUsd, latencyMs: u.latencyMs } }),
        };
      });
    },

    clear(conversationId: string) {
      db.delete(messages).where(eq(messages.conversationId, conversationId)).run();
      db.update(conversations).set({ activeLeafId: null, updatedAt: new Date() }).where(eq(conversations.id, conversationId)).run();
    },

    /**
     * Saves the user message and an empty assistant message, then returns a `run` function that
     * streams the reply (forwarding chunks via `forward`) and saves the result.
     */
    async prepareSend(input: { conversationId: string; text: string; model?: string; reasoning?: boolean }) {
      const conv = db.select().from(conversations).where(eq(conversations.id, input.conversationId)).get();
      if (!conv) throw new Error('Conversation not found');
      if (streaming.has(conv.id)) throw new Error('A reply is already in progress for this chat.');
      const bot = conv.personaId ? db.select().from(personas).where(eq(personas.id, conv.personaId)).get() : undefined;
      const ref = await resolveModel(input.model, bot?.defaultModel ?? null);
      const { providerId, modelId } = parseModelRef(ref)!;

      const history: UnifiedMessage[] = branch(conv.activeLeafId)
        .filter((m) => m.role !== 'system')
        .map((m) => ({
          role: m.role as UnifiedMessage['role'],
          content: (m.content as StoredPart[]).filter((p): p is ContentPart => REQUEST_PARTS.has(p.type)),
        }))
        .filter((m) => m.content.length > 0);

      const userContent: ContentPart[] = [{ type: 'text', text: input.text }];
      const now = Date.now();
      const userMsg = db
        .insert(messages)
        .values({ conversationId: conv.id, parentId: conv.activeLeafId, role: 'user', content: userContent, createdAt: new Date(now) })
        .returning()
        .get();
      const assistant = db
        .insert(messages)
        .values({ conversationId: conv.id, parentId: userMsg.id, role: 'assistant', content: [], providerId, modelId, createdAt: new Date(now + 1) })
        .returning()
        .get();
      db.update(conversations)
        .set({
          activeLeafId: assistant.id,
          updatedAt: new Date(),
          localOnly: providers.isLocal(providerId),
          ...(!conv.activeLeafId && { title: input.text.slice(0, 80) }),
        })
        .where(eq(conversations.id, conv.id))
        .run();
      streaming.add(conv.id);

      const request = {
        model: modelId,
        system: bot?.systemPrompt || undefined,
        messages: [...history, { role: 'user' as const, content: userContent }],
        reasoning: input.reasoning,
      };

      const run = async (stream: (onChunk: (c: UnifiedChunk) => void) => Promise<void>) => {
        const started = Date.now();
        let text = '';
        let reasoning = '';
        const extra: StoredPart[] = [];
        let finish: string | null = null;
        let tokens: { in: number; out: number } | null = null;
        try {
          await stream((c) => {
            if (c.type === 'text') text += c.delta;
            else if (c.type === 'reasoning') reasoning += c.delta;
            else if (c.type === 'tool_call') extra.push({ type: 'tool_call', id: c.id, name: c.name, arguments: c.arguments });
            else if (c.type === 'citation') extra.push({ type: 'citation', url: c.url, title: c.title });
            else if (c.type === 'notice') extra.push({ type: 'notice', message: c.message });
            else if (c.type === 'error') extra.push({ type: 'error', message: c.message });
            else if (c.type === 'usage') tokens = { in: c.inputTokens, out: c.outputTokens };
            else if (c.type === 'finish') finish = c.reason;
          });
        } finally {
          const content: StoredPart[] = [
            ...(reasoning ? [{ type: 'reasoning' as const, text: reasoning }] : []),
            ...(text ? [{ type: 'text' as const, text }] : []),
            ...extra,
          ];
          db.update(messages).set({ content, finishReason: finish }).where(eq(messages.id, assistant.id)).run();
          const t = tokens as { in: number; out: number } | null;
          if (t) {
            db.insert(usage)
              .values({
                messageId: assistant.id,
                conversationId: conv.id,
                providerId,
                modelId,
                inputTokens: t.in,
                outputTokens: t.out,
                costUsd: costUsd(lookupModel(providerId, modelId), t.in, t.out),
                latencyMs: Date.now() - started,
              })
              .run();
          }
          db.update(conversations).set({ updatedAt: new Date() }).where(eq(conversations.id, conv.id)).run();
          streaming.delete(conv.id);
        }
      };

      return { userMessageId: userMsg.id, assistantMessageId: assistant.id, model: ref, providerId, request, run };
    },
  };
  return service;
}

export type BotService = ReturnType<typeof createBotService>;
