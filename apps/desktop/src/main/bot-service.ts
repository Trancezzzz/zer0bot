import { and, asc, desc, eq, inArray, isNotNull, or, sql } from 'drizzle-orm';
import {
  costUsd,
  LEGACY_AVATARS,
  parseModelRef,
  toModelRef,
  type BotInput,
  type BotSummary,
  type ChatHit,
  type ChatSettings,
  type ConversationSummary,
  type ProjectSummary,
  type AttachmentInput,
  type ContentPart,
  type StoredMessage,
  type StoredPart,
  type UnifiedChunk,
  type UnifiedMessage,
  type ToolDef,
} from '@zer0bot/core';
import { lookupModel } from '@zer0bot/providers';
import type { Db } from './db';
import { conversations, messages, personas, projects, settings, usage } from './db/schema';
import type { AttachmentStore } from './attachments';
import type { ProviderService } from './providers-service';
import { trimLoop } from './loop';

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
  /** Replies in flight per conversation (Compare runs several at once). */
  const streaming = new Map<string, number>();
  const begin = (id: string) => streaming.set(id, (streaming.get(id) ?? 0) + 1);
  const end = (id: string) => {
    const n = (streaming.get(id) ?? 1) - 1;
    if (n > 0) streaming.set(id, n);
    else streaming.delete(id);
  };

  const getSetting = <T>(key: string): T | null =>
    (db.select().from(settings).where(eq(settings.key, key)).get()?.value as T | undefined) ?? null;

  /**
   * Startup housekeeping. Earlier versions seeded six starter bots; they are gone now. Starters you
   * never chatted with are removed; ones with chats become ordinary bots so nothing is lost.
   */
  function tidy() {
    for (const [glyph, icon] of Object.entries(LEGACY_AVATARS)) {
      db.update(personas).set({ avatar: icon }).where(eq(personas.avatar, glyph)).run();
    }
    for (const p of db.select({ id: personas.id }).from(personas).where(eq(personas.builtin, true)).all()) {
      const used = db.select({ id: messages.id }).from(messages).innerJoin(conversations, eq(messages.conversationId, conversations.id)).where(eq(conversations.personaId, p.id)).limit(1).get();
      if (used) db.update(personas).set({ builtin: false }).where(eq(personas.id, p.id)).run();
      else service.delete(p.id);
    }
  }

  type BotParams = { starters?: string[]; temperature?: number | null; maxTokens?: number | null; sandbox?: { enabled: boolean; fullAccess: boolean }; contextMessages?: number | null; think?: boolean };
  const paramsOf = (p: { params: Record<string, unknown> | null }) => (p.params ?? {}) as BotParams;
  const chatOf = (c: typeof conversations.$inferSelect) => (c.settings ?? {}) as ChatSettings;
  /** Sampling for a request: the chat's overrides, else the bot's (only values someone set). */
  const sampling = (p: { params: Record<string, unknown> | null } | undefined, conv?: typeof conversations.$inferSelect) => {
    const bot = p ? paramsOf(p) : {};
    const chat = conv ? chatOf(conv) : {};
    const temperature = chat.temperature ?? bot.temperature;
    const maxTokens = chat.maxTokens ?? bot.maxTokens;
    return { ...(typeof temperature === 'number' && { temperature }), ...(typeof maxTokens === 'number' && { maxTokens }) };
  };
  /** The chat's (else the bot's) "last N messages" limit, applied to a history path. */
  const trimmed = (rows: (typeof messages.$inferSelect)[], conv: typeof conversations.$inferSelect, bot?: { params: Record<string, unknown> | null }) =>
    trimHistory(rows, chatOf(conv).contextMessages ?? (bot ? paramsOf(bot).contextMessages : null) ?? null);
  /** Splits BotInput into columns and the params JSON (merged with what's stored). */
  function toRow<T extends Partial<BotInput>>(input: T, stored: Record<string, unknown> | null = null): Omit<T, 'starters' | 'temperature' | 'maxTokens' | 'sandbox' | 'contextMessages' | 'think'> & { params: Record<string, unknown> } {
    const { starters, temperature, maxTokens, sandbox, contextMessages, think, ...cols } = input;
    const params: BotParams = { ...(stored as BotParams | null) };
    if (starters !== undefined) params.starters = starters;
    if (temperature !== undefined) params.temperature = temperature;
    if (maxTokens !== undefined) params.maxTokens = maxTokens;
    if (sandbox !== undefined) params.sandbox = sandbox;
    if (contextMessages !== undefined) params.contextMessages = contextMessages;
    if (think !== undefined) params.think = think;
    return { ...cols, params: params as Record<string, unknown> };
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
      .where(and(eq(conversations.personaId, botId), eq(conversations.archived, false), eq(conversations.isPrivate, false)))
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

  function requireIdle(conversationId: string) {
    const conv = db.select().from(conversations).where(eq(conversations.id, conversationId)).get();
    if (!conv) throw new Error('Conversation not found');
    if (streaming.has(conv.id)) throw new Error('A reply is already in progress for this chat.');
    return conv;
  }

  const botFor = (conv: typeof conversations.$inferSelect) =>
    conv.personaId ? db.select().from(personas).where(eq(personas.id, conv.personaId)).get() : undefined;
  const projectFor = (conv: typeof conversations.$inferSelect) =>
    conv.projectId ? db.select().from(projects).where(eq(projects.id, conv.projectId)).get() : undefined;
  /** Bot instructions, then the project's shared instructions (if the chat is in a project). */
  const systemFor = (bot: { systemPrompt: string } | undefined, conv: typeof conversations.$inferSelect, extra?: string) => {
    const p = projectFor(conv);
    const chat = conv.systemPrompt?.trim() && `Instructions for this chat:\n${conv.systemPrompt.trim()}`;
    return [bot?.systemPrompt, p?.instructions?.trim() && `Project "${p.name}" instructions:\n${p.instructions.trim()}`, chat, extra].filter(Boolean).join('\n\n') || undefined;
  };
  const summarize = (c: typeof conversations.$inferSelect): ConversationSummary => {
    const p = projectFor(c);
    return { id: c.id, botId: c.personaId ?? null, title: c.title, pinned: c.pinned, updatedAt: c.updatedAt.getTime(), localOnly: c.localOnly, archived: c.archived, isPrivate: c.isPrivate, instructions: c.systemPrompt, settings: chatOf(c), project: p ? { id: p.id, name: p.name, defaultModel: p.defaultModel } : null };
  };
  /** Chats with at least one message, joined with their bot, newest first. */
  const hits = (where: ReturnType<typeof and>, limit: number): ChatHit[] =>
    db
      .select({ id: conversations.id, title: conversations.title, botId: personas.id, botName: personas.name, updatedAt: conversations.updatedAt, projectId: conversations.projectId })
      .from(conversations)
      .innerJoin(personas, eq(conversations.personaId, personas.id))
      .where(and(isNotNull(conversations.activeLeafId), eq(conversations.archived, false), eq(conversations.isPrivate, false), where))
      .orderBy(desc(conversations.updatedAt))
      .limit(limit)
      .all()
      .map((h) => ({ ...h, updatedAt: h.updatedAt.getTime() }));

  function checkVision(providerId: string, modelId: string, atts?: AttachmentInput[]) {
    if (atts?.some((a) => a.type === 'image') && lookupModel(providerId, modelId)?.capabilities.vision === false) {
      throw new Error(`${modelId} can't see images. Pick a model with the vision (eye) badge, or remove the image.`);
    }
  }

  const toUnified = (rows: (typeof messages.$inferSelect)[]): UnifiedMessage[] =>
    rows
      .filter((m) => m.role !== 'system')
      .map((m) => ({
        role: m.role as UnifiedMessage['role'],
        // Generated images live on assistant messages, which providers reject: describe them instead.
        content: attachments.resolve(
          m.role === 'assistant' ? (m.content as StoredPart[]).map((p): StoredPart => (p.type === 'image_ref' ? { type: 'text', text: `[generated image: ${p.name}]` } : p)) : (m.content as StoredPart[]),
        ),
      }))
      .filter((m) => m.content.length > 0);

  function insertUser(conv: typeof conversations.$inferSelect, parentId: string | null, text: string | undefined, atts: AttachmentInput[] | undefined, at: number) {
    if (parentId && !db.select({ id: messages.id }).from(messages).where(and(eq(messages.id, parentId), eq(messages.conversationId, conv.id))).get()) {
      throw new Error('Parent message not found');
    }
    return db.insert(messages).values({ conversationId: conv.id, parentId, role: 'user', content: userParts(text, atts), createdAt: new Date(at) }).returning().get();
  }

  const insertAssistant = (conversationId: string, parentId: string, providerId: string, modelId: string, at: number) =>
    db.insert(messages).values({ conversationId, parentId, role: 'assistant', content: [], providerId, modelId, createdAt: new Date(at) }).returning().get();

  function touchConversation(conv: typeof conversations.$inferSelect, leafId: string, providerIds: string[], text?: string, atts?: AttachmentInput[]) {
    const local = providerIds.every((p) => providers.isLocal(p));
    db.update(conversations)
      .set({
        activeLeafId: leafId,
        updatedAt: new Date(),
        // Privacy rule: a chat that has used a cloud model is no longer "local only".
        localOnly: local && (conv.localOnly || !conv.activeLeafId),
        ...(!conv.activeLeafId && { title: (text?.trim() || atts?.[0]?.name || 'New chat').replace(/\s+/g, ' ').slice(0, 80) }),
      })
      .where(eq(conversations.id, conv.id))
      .run();
  }

  /** Streams one reply into its placeholder message and records usage when done. */
  function makeRun(conversationId: string, assistantId: string, providerId: string, modelId: string, preset: { url: string; title?: string }[] = []) {
    return async (stream: (onChunk: (c: UnifiedChunk) => void) => Promise<void>) => {
      const started = Date.now();
      let text = '';
      let reasoning = '';
      const extra: StoredPart[] = preset.map((c) => ({ type: 'citation' as const, url: c.url, title: c.title }));
      let finish = null as string | null;
      let tokens = null as { in: number; out: number } | null;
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
          ...(text ? [{ type: 'text' as const, text: trimLoop(text) }] : []),
          ...extra,
        ];
        db.update(messages).set({ content, finishReason: finish }).where(eq(messages.id, assistantId)).run();
        if (tokens) {
          db.insert(usage)
            .values({
              messageId: assistantId,
              conversationId,
              providerId,
              modelId,
              inputTokens: tokens.in,
              outputTokens: tokens.out,
              costUsd: costUsd(lookupModel(providerId, modelId), tokens.in, tokens.out),
              latencyMs: Date.now() - started,
            })
            .run();
        }
        db.update(conversations).set({ updatedAt: new Date() }).where(eq(conversations.id, conversationId)).run();
        end(conversationId);
      }
      const toolCalls = extra.flatMap((p) => (p.type === 'tool_call' ? [{ id: p.id, name: p.name, arguments: p.arguments }] : []));
      return { text, finish, error: extra.find((p) => p.type === 'error')?.message ?? null, toolCalls };
    };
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
    tidy,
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
            enabledTools: p.enabledTools ?? null,
            starters: paramsOf(p).starters ?? [],
            temperature: paramsOf(p).temperature ?? null,
            maxTokens: paramsOf(p).maxTokens ?? null,
            sandbox: paramsOf(p).sandbox ?? { enabled: true, fullAccess: true },
            contextMessages: paramsOf(p).contextMessages ?? null,
            think: paramsOf(p).think ?? false,
            conversationId: conv?.id ?? null,
            lastMessage: last ? preview(last.content as StoredPart[]) || null : null,
            lastAt: (last?.createdAt ?? conv?.updatedAt)?.getTime() ?? null,
            streaming: conv ? streaming.has(conv.id) : false,
          };
        });
    },

    create(input: BotInput): { id: string } {
      const sort = db.select({ s: personas.sort }).from(personas).orderBy(desc(personas.sort)).get()?.s ?? 0;
      return db.insert(personas).values({ ...toRow(input), sort: sort + 1 }).returning({ id: personas.id }).get();
    },

    update({ id, ...patch }: Partial<BotInput> & { id: string }) {
      const stored = db.select({ params: personas.params }).from(personas).where(eq(personas.id, id)).get()?.params ?? null;
      db.update(personas).set({ ...toRow(patch, stored), updatedAt: new Date() }).where(eq(personas.id, id)).run();
    },

    delete(id: string) {
      const convIds = db.select({ id: conversations.id }).from(conversations).where(eq(conversations.personaId, id)).all().map((c) => c.id);
      if (convIds.length) db.delete(conversations).where(inArray(conversations.id, convIds)).run();
      db.delete(personas).where(eq(personas.id, id)).run();
    },

    open(botId: string, fresh = false, isPrivate = false): { conversationId: string } {
      const bot = db.select().from(personas).where(eq(personas.id, botId)).get();
      if (!bot) throw new Error('Bot not found');
      const existing = fresh || isPrivate ? undefined : latestConversation(botId);
      if (existing) return { conversationId: existing.id };
      const conv = db.insert(conversations).values({ personaId: botId, title: isPrivate ? 'Private chat' : bot.name, isPrivate }).returning().get();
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
          ...(m.feedback === 1 || m.feedback === -1 ? { feedback: { rating: m.feedback as 1 | -1, note: m.feedbackNote } } : {}),
          ...(u && { usage: { inputTokens: u.inputTokens, outputTokens: u.outputTokens, costUsd: u.costUsd, latencyMs: u.latencyMs } }),
        };
      });
    },

    /** Rates a reply (null clears the rating and note). */
    setFeedback(messageId: string, rating: 1 | -1 | null, note?: string | null) {
      db.update(messages).set({ feedback: rating, feedbackNote: rating === null ? null : (note || null) }).where(and(eq(messages.id, messageId), eq(messages.role, 'assistant'))).run();
    },

    /** Specific messages (e.g. all Compare replies, not just the shown branch). */
    messagesByIds(conversationId: string, ids: string[]): StoredMessage[] {
      const wanted = new Set(ids);
      return service.messagesAll(conversationId).filter((m) => wanted.has(m.id));
    },

    messagesAll(conversationId: string): StoredMessage[] {
      const rows = db.select().from(messages).where(eq(messages.conversationId, conversationId)).orderBy(asc(messages.createdAt)).all();
      const usageBy = new Map(rows.length ? db.select().from(usage).where(inArray(usage.messageId, rows.map((m) => m.id))).all().map((u) => [u.messageId, u]) : []);
      const siblings = new Map<string | null, string[]>();
      for (const m of rows) siblings.set(m.parentId, [...(siblings.get(m.parentId) ?? []), m.id]);
      return rows.map((m) => {
        const u = usageBy.get(m.id);
        return {
          id: m.id, parentId: m.parentId, role: m.role === 'system' ? 'user' : m.role, content: m.content as StoredPart[],
          providerId: m.providerId, modelId: m.modelId, finishReason: m.finishReason, createdAt: m.createdAt.getTime(),
          siblingIds: siblings.get(m.parentId) ?? [m.id],
          ...(m.feedback === 1 || m.feedback === -1 ? { feedback: { rating: m.feedback as 1 | -1, note: m.feedbackNote } } : {}),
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

    /** One bot's chats, or (no botId) the most recent chats across every bot. */
    conversations(botId?: string, archived = false): ConversationSummary[] {
      return db.select().from(conversations).where(and(botId ? eq(conversations.personaId, botId) : undefined, eq(conversations.archived, archived), eq(conversations.isPrivate, false)))
        .orderBy(desc(conversations.pinned), desc(conversations.updatedAt)).limit(botId ? 1000 : 300).all()
        .filter((c) => c.activeLeafId)
        .map(summarize);
    },

    conversation(id: string): ConversationSummary | null {
      const c = db.select().from(conversations).where(eq(conversations.id, id)).get();
      return c ? summarize(c) : null;
    },

    archiveConversation(id: string, archived: boolean) {
      db.update(conversations).set({ archived }).where(eq(conversations.id, id)).run();
    },

    setProject(conversationId: string, projectId: string | null) {
      db.update(conversations).set({ projectId }).where(eq(conversations.id, conversationId)).run();
    },

    /** Title or message-text match across all bots (case-insensitive); empty query = most recent. */
    search(query: string, limit = 20): ChatHit[] {
      const q = query.trim();
      if (!q) return hits(undefined, limit);
      const pattern = `%${q.replace(/[\\%_]/g, (m) => '\\' + m)}%`;
      const inMessages = sql`exists (select 1 from ${messages} where ${messages.conversationId} = ${conversations.id} and ${messages.content} like ${pattern} escape '\\')`;
      return hits(or(sql`${conversations.title} like ${pattern} escape '\\'`, inMessages), limit);
    },

    projects(): ProjectSummary[] {
      const counts = new Map(
        db.select({ id: conversations.projectId, n: sql<number>`count(*)` }).from(conversations)
          .where(and(isNotNull(conversations.projectId), isNotNull(conversations.activeLeafId), eq(conversations.archived, false), eq(conversations.isPrivate, false)))
          .groupBy(conversations.projectId).all().map((r) => [r.id, r.n]),
      );
      return db.select().from(projects).orderBy(asc(projects.name)).all()
        .map((p) => ({ id: p.id, name: p.name, instructions: p.instructions ?? '', defaultModel: p.defaultModel, chatCount: counts.get(p.id) ?? 0, updatedAt: p.updatedAt.getTime() }));
    },

    saveProject(input: { id?: string; name: string; instructions: string; defaultModel: string | null }): { id: string } {
      const row = { name: input.name, instructions: input.instructions, defaultModel: input.defaultModel, updatedAt: new Date() };
      if (input.id) {
        db.update(projects).set(row).where(eq(projects.id, input.id)).run();
        return { id: input.id };
      }
      return db.insert(projects).values(row).returning({ id: projects.id }).get();
    },

    deleteProject(id: string) {
      db.delete(projects).where(eq(projects.id, id)).run(); // chats are unfiled (FK: set null)
    },

    projectChats: (projectId: string): ChatHit[] => hits(eq(conversations.projectId, projectId), 200),

    /** Most recently active chats across all bots (tray "Recent chats"). */
    recent(limit = 5) {
      return db
        .select({ id: conversations.id, title: conversations.title, botName: personas.name })
        .from(conversations)
        .innerJoin(personas, eq(conversations.personaId, personas.id))
        .where(and(eq(conversations.archived, false), eq(conversations.isPrivate, false), isNotNull(conversations.activeLeafId)))
        .orderBy(desc(conversations.updatedAt))
        .limit(limit)
        .all();
    },

    setChatSettings(conversationId: string, patch: { instructions?: string | null; settings?: ChatSettings }) {
      const conv = db.select().from(conversations).where(eq(conversations.id, conversationId)).get();
      if (!conv) throw new Error('Conversation not found');
      db.update(conversations)
        .set({
          ...(patch.instructions !== undefined && { systemPrompt: patch.instructions?.trim() || null }),
          ...(patch.settings && { settings: { ...chatOf(conv), ...patch.settings } }),
        })
        .where(eq(conversations.id, conversationId))
        .run();
    },

    isPrivate: (conversationId: string) => db.select({ p: conversations.isPrivate }).from(conversations).where(eq(conversations.id, conversationId)).get()?.p ?? false,

    /** Deletes every private chat (on start and quit). Triggers keep this out of sync. */
    purgePrivate() {
      db.delete(conversations).where(eq(conversations.isPrivate, true)).run();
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
    /** Adds a finished user → assistant exchange (e.g. an image generation) at the end of the active branch. */
    appendExchange(conversationId: string, userText: string, reply: StoredPart[], providerId: string, modelId: string): void {
      const conv = db.select().from(conversations).where(eq(conversations.id, conversationId)).get();
      if (!conv) throw new Error('Conversation not found');
      const now = Date.now();
      const user = insertUser(conv, conv.activeLeafId, userText, undefined, now);
      const reply_ = db.insert(messages).values({ conversationId, parentId: user.id, role: 'assistant', content: reply, providerId, modelId, createdAt: new Date(now + 1) }).returning().get();
      touchConversation(conv, reply_.id, providerId === 'automatic1111' ? [] : [providerId], userText); // A1111 is local: keeps local-only chats local
    },
    isLocalOnly: (conversationId: string) => db.select({ l: conversations.localOnly }).from(conversations).where(eq(conversations.id, conversationId)).get()?.l ?? false,

    async prepareSend(input: {
      conversationId: string;
      text?: string;
      model?: string;
      reasoning?: boolean;
      parentId?: string | null;
      replyTo?: string;
      attachments?: AttachmentInput[];
      asBot?: string;
      /** Native tool definitions to offer the model. */
      toolDefs?: ToolDef[];
      /** Extra system text (knowledge context, text-based tool instructions). */
      systemExtra?: string;
      /** Sources shown under the reply (knowledge excerpts given to the model). */
      citations?: { url: string; title?: string }[];
    }) {
      const conv = requireIdle(input.conversationId);
      // @mention: this one message is answered by another bot (its prompt and default model).
      const mentioned = input.asBot ? db.select().from(personas).where(eq(personas.id, input.asBot)).get() : undefined;
      if (input.asBot && !mentioned) throw new Error('Mentioned bot not found');
      const bot = mentioned ?? botFor(conv);
      const ref = await resolveModel(mentioned?.defaultModel ?? input.model, projectFor(conv)?.defaultModel ?? bot?.defaultModel ?? null);
      const { providerId, modelId } = parseModelRef(ref)!;
      checkVision(providerId, modelId, input.attachments);

      const now = Date.now();
      let userMsg: typeof messages.$inferSelect;
      if (input.replyTo) {
        const existing = db.select().from(messages).where(and(eq(messages.id, input.replyTo), eq(messages.conversationId, conv.id))).get();
        if (!existing || existing.role !== 'user') throw new Error('Can only regenerate a reply to a user message');
        userMsg = existing;
      } else {
        userMsg = insertUser(conv, input.parentId !== undefined ? input.parentId : conv.activeLeafId, input.text, input.attachments, now);
      }
      const history = toUnified(trimmed(branch(userMsg.id), conv, bot));
      const assistant = insertAssistant(conv.id, userMsg.id, providerId, modelId, now + 1);
      touchConversation(conv, assistant.id, [providerId], input.text, input.attachments);
      begin(conv.id);

      return {
        userMessageId: userMsg.id,
        assistantMessageId: assistant.id,
        model: ref,
        providerId,
        request: {
          model: modelId,
          system: systemFor(bot, conv, input.systemExtra),
          messages: history,
          reasoning: input.reasoning,
          ...sampling(bot, conv),
          ...(input.toolDefs?.length && { tools: input.toolDefs }),
        },
        run: makeRun(conv.id, assistant.id, providerId, modelId, input.citations),
        bot: bot ? { id: bot.id, name: bot.name } : null,
      };
    },

    /**
     * Compare mode: one user message, then one reply per model as siblings, all streaming at
     * once. "Continue with this answer" is just switching the branch to the chosen reply.
     */
    async prepareCompare(input: { conversationId: string; text?: string; models: string[]; reasoning?: boolean; attachments?: AttachmentInput[] }) {
      const conv = requireIdle(input.conversationId);
      const bot = botFor(conv);
      const configured = new Set(providers.configured().map((p) => p.id));
      const targets = input.models.map((ref) => {
        const parsed = parseModelRef(ref);
        if (!parsed || !configured.has(parsed.providerId)) throw new Error(ref + " isn't connected");
        checkVision(parsed.providerId, parsed.modelId, input.attachments);
        return { ref, ...parsed };
      });
      const now = Date.now();
      const userMsg = insertUser(conv, conv.activeLeafId, input.text, input.attachments, now);
      const history = toUnified(trimmed(branch(userMsg.id), conv, bot));
      const runs = targets.map((t, i) => {
        const assistant = insertAssistant(conv.id, userMsg.id, t.providerId, t.modelId, now + 1 + i);
        begin(conv.id);
        return {
          assistantMessageId: assistant.id,
          model: t.ref,
          providerId: t.providerId,
          request: { model: t.modelId, system: systemFor(bot, conv), messages: history, reasoning: input.reasoning, ...sampling(bot, conv) },
          run: makeRun(conv.id, assistant.id, t.providerId, t.modelId),
        };
      });
      touchConversation(conv, runs[0]!.assistantMessageId, targets.map((t) => t.providerId), input.text, input.attachments);
      return { userMessageId: userMsg.id, runs, bot: bot ? { id: bot.id, name: bot.name } : null };
    },

    /** Personal leaderboard from blind compares. */
    recordPick(winner: string, contenders: string[]) {
      const board = getSetting<Record<string, { wins: number; rounds: number }>>('leaderboard') ?? {};
      for (const ref of new Set([winner, ...contenders])) {
        const e = (board[ref] ??= { wins: 0, rounds: 0 });
        e.rounds += 1;
        if (ref === winner) e.wins += 1;
      }
      db.insert(settings).values({ key: 'leaderboard', value: board }).onConflictDoUpdate({ target: settings.key, set: { value: board } }).run();
      return board;
    },
    leaderboard: () => getSetting<Record<string, { wins: number; rounds: number }>>('leaderboard') ?? {},

    /** The model a send would use (for deciding native vs text tool calling up front). */
    async resolveModelFor(conversationId: string, explicit?: string, asBot?: string) {
      const conv = db.select().from(conversations).where(eq(conversations.id, conversationId)).get();
      if (!conv) throw new Error('Conversation not found');
      const mentioned = asBot ? db.select().from(personas).where(eq(personas.id, asBot)).get() : undefined;
      const bot = mentioned ?? botFor(conv);
      return resolveModel(mentioned?.defaultModel ?? explicit, projectFor(conv)?.defaultModel ?? bot?.defaultModel ?? null);
    },

    /** Keeps a conversation marked busy across all steps of an agent turn. */
    hold: (conversationId: string) => begin(conversationId),
    release: (conversationId: string) => end(conversationId),

    /**
     * Agent step: saves tool results as a 'tool' message under the assistant message that asked
     * for them, then prepares the next assistant reply with the updated history.
     */
    prepareToolStep(
      conversationId: string,
      parentAssistantId: string,
      results: Extract<ContentPart, { type: 'tool_result' }>[],
      base: { providerId: string; modelId: string; system?: string; tools?: ToolDef[]; reasoning?: boolean; temperature?: number; maxTokens?: number },
      citations: { url: string; title?: string }[] = [],
    ) {
      const conv = db.select().from(conversations).where(eq(conversations.id, conversationId)).get();
      if (!conv) throw new Error('Conversation not found');
      const now = Date.now();
      const toolMsg = db
        .insert(messages)
        .values({ conversationId, parentId: parentAssistantId, role: 'tool', content: [...results, ...citations.map((c) => ({ type: 'citation' as const, url: c.url, title: c.title }))], createdAt: new Date(now) })
        .returning()
        .get();
      const assistant = insertAssistant(conversationId, toolMsg.id, base.providerId, base.modelId, now + 1);
      db.update(conversations).set({ activeLeafId: assistant.id, updatedAt: new Date() }).where(eq(conversations.id, conversationId)).run();
      begin(conversationId);
      return {
        assistantMessageId: assistant.id,
        request: {
          model: base.modelId,
          system: base.system,
          messages: toUnified(trimmed(branch(toolMsg.id), conv, botFor(conv))),
          reasoning: base.reasoning,
          ...(base.temperature !== undefined && { temperature: base.temperature }),
          ...(base.maxTokens !== undefined && { maxTokens: base.maxTokens }),
          ...(base.tools?.length && { tools: base.tools }),
        },
        run: makeRun(conversationId, assistant.id, base.providerId, base.modelId),
      };
    },
  };
  return service;
}

export type BotService = ReturnType<typeof createBotService>;

/**
 * Keeps roughly the last `n` messages of a history path, always starting at a user message so a
 * turn (with its tool calls and results) is never cut in half. null = keep everything.
 */
export function trimHistory<T extends { role: string }>(rows: T[], n: number | null): T[] {
  if (!n || rows.length <= n) return rows;
  let start = rows.length - n;
  while (start < rows.length && rows[start]!.role !== 'user') start++;
  if (start >= rows.length) {
    start = rows.length - 1; // the current turn alone is longer than n: keep it whole
    while (start > 0 && rows[start]!.role !== 'user') start--;
  }
  return rows.slice(start);
}

