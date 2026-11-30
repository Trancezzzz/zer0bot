import { and, asc, desc, eq, inArray, isNotNull } from 'drizzle-orm';
import {
  costUsd,
  LEGACY_AVATARS,
  parseModelRef,
  STARTER_BOTS,
  toModelRef,
  type BotInput,
  type BotSummary,
  type ConversationSummary,
  type AttachmentInput,
  type StoredMessage,
  type StoredPart,
  type UnifiedChunk,
  type UnifiedMessage,
} from '@zer0bot/core';
import { lookupModel } from '@zer0bot/providers';
import type { Db } from './db';
import { conversations, messages, personas, settings, usage } from './db/schema';
import type { AttachmentStore } from './attachments';
import type { ProviderService } from './providers-service';

/** One-line plain-text preview for the sidebar, with markdown syntax stripped. */
export const preview = (parts: StoredPart[]) =>
  parts
    .map((p) => (p.type === 'text' ? p.text : p.type === 'error' ? `Error: ${p.message}` : ''))
    .join(' ')
    .replace(/```[\w-]*\n?/g, ' ') // code fence markers (the code itself stays)
    .replace(/!?\[([^\]]*)\]\([^)]*\)/g, '$1') // links and images → their text
    .replace(/[*_~`>#|$]+/g, '') // emphasis, inline code, quotes, headings, table pipes, math delimiters
    .replace(/\s+/g, ' ')
    .trim()
    .slice(0, 140);

export function createBotService(db: Db, providers: ProviderService, attachments: AttachmentStore) {
  const streaming = new Set<string>(); // conversation ids with a reply in flight

  const getSetting = <T>(key: string): T | null =>
    (db.select().from(settings).where(eq(settings.key, key)).get()?.value as T | undefined) ?? null;

  function seed() {
    for (const [glyph, icon] of Object.entries(LEGACY_AVATARS)) {
      db.update(personas).set({ avatar: icon }).where(eq(personas.avatar, glyph)).run();
    }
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
    // Probe all providers at once; keep the configured order when picking.
    const configured = providers.configured();
    const listings = await Promise.all(configured.map((p) => providers.models(p.id).catch(() => [])));
    for (const [i, p] of configured.entries()) {
      const first = listings[i]?.[0];
      if (first) return toModelRef(p.id, first.id);
    }
    throw new Error('No model available. Add an API key or start a local model in Settings → Providers.');
  }

  /** User message parts: images saved to disk as refs, documents as text, then the typed text. */
  function userParts(text: string | undefined, atts: AttachmentInput[] = []): StoredPart[] {
    const parts: StoredPart[] = atts.map((a) =>
      a.type === 'image' ? attachments.saveImage(a.name, a.mimeType, a.data) : { type: 'file', name: a.name, mimeType: a.mimeType, text: a.text },
    );
    if (text?.trim()) parts.push({ type: 'text', text });
    return parts;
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
      if (!path.length) return [];
      const ids = path.map((m) => m.id);
      const usageBy = new Map(db.select().from(usage).where(inArray(usage.messageId, ids)).all().map((u) => [u.messageId, u]));
      // Sibling lists for branch navigation (← 2/3 →): one query for the whole conversation.
      const siblings = new Map<string | null, string[]>();
      for (const m of db.select({ id: messages.id, parentId: messages.parentId }).from(messages)
        .where(eq(messages.conversationId, conversationId)).orderBy(asc(messages.createdAt)).all()) {
        siblings.set(m.parentId, [...(siblings.get(m.parentId) ?? []), m.id]);
      }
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
          siblingIds: siblings.get(m.parentId) ?? [m.id],
          ...(u && { usage: { inputTokens: u.inputTokens, outputTokens: u.outputTokens, costUsd: u.costUsd, latencyMs: u.latencyMs } }),
        };
      });
    },

    switchBranch(conversationId: string, messageId: string) {
      const target = db.select().from(messages).where(and(eq(messages.id, messageId), eq(messages.conversationId, conversationId))).get();
      if (!target) throw new Error('Message not found');
      let leaf = target.id;
      for (;;) {
        const child = db.select({ id: messages.id }).from(messages).where(eq(messages.parentId, leaf)).orderBy(desc(messages.createdAt)).get();
        if (!child) break;
        leaf = child.id;
      }
      db.update(conversations).set({ activeLeafId: leaf }).where(eq(conversations.id, conversationId)).run();
    },

    conversations(botId: string): ConversationSummary[] {
      return db.select().from(conversations).where(and(eq(conversations.personaId, botId), eq(conversations.archived, false)))
        .orderBy(desc(conversations.pinned), desc(conversations.updatedAt)).all()
        .filter((c) => c.activeLeafId)
        .map((c) => ({ id: c.id, title: c.title, pinned: c.pinned, updatedAt: c.updatedAt.getTime(), localOnly: c.localOnly }));
    },

    conversation(id: string): ConversationSummary | null {
      const c = db.select().from(conversations).where(eq(conversations.id, id)).get();
      return c ? { id: c.id, title: c.title, pinned: c.pinned, updatedAt: c.updatedAt.getTime(), localOnly: c.localOnly } : null;
    },

    /** Most recently active chats across all bots (tray "Recent chats"). */
    recent(limit = 5) {
      return db
        .select({ id: conversations.id, title: conversations.title, botName: personas.name })
        .from(conversations)
        .innerJoin(personas, eq(conversations.personaId, personas.id))
        .where(and(eq(conversations.archived, false), isNotNull(conversations.activeLeafId)))
        .orderBy(desc(conversations.updatedAt))
        .limit(limit)
        .all();
    },

    /** The bot a conversation belongs to, or null. */
    botOf(conversationId: string): { id: string; name: string } | null {
      const row = db
        .select({ id: personas.id, name: personas.name })
        .from(conversations)
        .innerJoin(personas, eq(conversations.personaId, personas.id))
        .where(eq(conversations.id, conversationId))
        .get();
      return row ?? null;
    },

    /** Finds a bot by id or (case-insensitive) name, for deep links. */
    findBot(idOrName: string) {
      const all = db.select({ id: personas.id, name: personas.name }).from(personas).all();
      return all.find((b) => b.id === idOrName) ?? all.find((b) => b.name.toLowerCase() === idOrName.toLowerCase()) ?? null;
    },

    renameConversation(id: string, title: string) {
      db.update(conversations).set({ title }).where(eq(conversations.id, id)).run();
    },

    pinConversation(id: string, pinned: boolean) {
      db.update(conversations).set({ pinned }).where(eq(conversations.id, id)).run();
    },

    deleteConversation(id: string) {
      db.delete(conversations).where(eq(conversations.id, id)).run();
    },

    clear(conversationId: string) {
      db.delete(messages).where(eq(messages.conversationId, conversationId)).run();
      db.update(conversations).set({ activeLeafId: null, updatedAt: new Date() }).where(eq(conversations.id, conversationId)).run();
    },

    /**
     * Saves the user message (unless regenerating) and an empty assistant message, then returns a
     * `run` function that streams the reply and saves the result.
     * - normal send: new user message after the current leaf
     * - edit (`parentId`): new user message as a sibling of the edited one
     * - regenerate (`replyTo`): new assistant message as a sibling of the previous reply
     */
    async prepareSend(input: {
      conversationId: string;
      text?: string;
      model?: string;
      reasoning?: boolean;
      parentId?: string | null;
      replyTo?: string;
      attachments?: AttachmentInput[];
    }) {
      const conv = db.select().from(conversations).where(eq(conversations.id, input.conversationId)).get();
      if (!conv) throw new Error('Conversation not found');
      if (streaming.has(conv.id)) throw new Error('A reply is already in progress for this chat.');
      const bot = conv.personaId ? db.select().from(personas).where(eq(personas.id, conv.personaId)).get() : undefined;
      const ref = await resolveModel(input.model, bot?.defaultModel ?? null);
      const { providerId, modelId } = parseModelRef(ref)!;

      const images = input.attachments?.filter((a) => a.type === 'image') ?? [];
      if (images.length && lookupModel(providerId, modelId)?.capabilities.vision === false) {
        throw new Error(`${modelId} can't see images. Pick a model with the vision (eye) badge, or remove the image.`);
      }

      const toUnified = (rows: (typeof messages.$inferSelect)[]): UnifiedMessage[] =>
        rows
          .filter((m) => m.role !== 'system')
          .map((m) => ({ role: m.role as UnifiedMessage['role'], content: attachments.resolve(m.content as StoredPart[]) }))
          .filter((m) => m.content.length > 0);

      const now = Date.now();
      let userMsg: typeof messages.$inferSelect;
      if (input.replyTo) {
        const existing = db.select().from(messages).where(and(eq(messages.id, input.replyTo), eq(messages.conversationId, conv.id))).get();
        if (!existing || existing.role !== 'user') throw new Error('Can only regenerate a reply to a user message');
        userMsg = existing;
      } else {
        const parentId = input.parentId !== undefined ? input.parentId : conv.activeLeafId;
        if (parentId && !db.select({ id: messages.id }).from(messages).where(and(eq(messages.id, parentId), eq(messages.conversationId, conv.id))).get()) {
          throw new Error('Parent message not found');
        }
        userMsg = db
          .insert(messages)
          .values({ conversationId: conv.id, parentId, role: 'user', content: userParts(input.text, input.attachments), createdAt: new Date(now) })
          .returning()
          .get();
      }
      const history = toUnified(branch(userMsg.id));
      const assistant = db
        .insert(messages)
        .values({ conversationId: conv.id, parentId: userMsg.id, role: 'assistant', content: [], providerId, modelId, createdAt: new Date(now + 1) })
        .returning()
        .get();
      const local = providers.isLocal(providerId);
      db.update(conversations)
        .set({
          activeLeafId: assistant.id,
          updatedAt: new Date(),
          // Privacy rule: a chat that has used a cloud model is no longer "local only".
          localOnly: local && (conv.localOnly || !conv.activeLeafId),
          ...(!conv.activeLeafId && { title: (input.text?.trim() || input.attachments?.[0]?.name || 'New chat').replace(/\s+/g, ' ').slice(0, 80) }),
        })
        .where(eq(conversations.id, conv.id))
        .run();
      streaming.add(conv.id);

      const request = { model: modelId, system: bot?.systemPrompt || undefined, messages: history, reasoning: input.reasoning };

      const run = async (stream: (onChunk: (c: UnifiedChunk) => void) => Promise<void>) => {
        const started = Date.now();
        let text = '';
        let reasoning = '';
        const extra: StoredPart[] = [];
        let finish = null as string | null;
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
        return { text, finish, error: extra.find((p) => p.type === 'error')?.message ?? null };
      };

      return {
        userMessageId: userMsg.id,
        assistantMessageId: assistant.id,
        model: ref,
        providerId,
        request,
        run,
        bot: bot ? { id: bot.id, name: bot.name } : null,
      };
    },
  };
  return service;
}

export type BotService = ReturnType<typeof createBotService>;
