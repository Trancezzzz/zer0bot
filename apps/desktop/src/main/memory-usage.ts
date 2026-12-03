import { desc, eq, sql } from 'drizzle-orm';
import type { MemoryItem, UsageSummary } from '@zer0bot/core';
import type { Tool } from '@zer0bot/tools';
import type { Db } from './db';
import { conversations, memories, usage } from './db/schema';

/** Opt-in memory: short facts the user approved, injected as a compact system-prompt block. */
export function createMemory(db: Db) {
  const service = {
    list: (): MemoryItem[] => db.select().from(memories).orderBy(desc(memories.updatedAt)).all().map((m) => ({ id: m.id, content: m.content, updatedAt: m.updatedAt.getTime() })),
    add: (content: string) => ({ id: db.insert(memories).values({ content: content.trim() }).returning({ id: memories.id }).get().id }),
    update: (id: string, content: string) => void db.update(memories).set({ content: content.trim(), updatedAt: new Date() }).where(eq(memories.id, id)).run(),
    delete: (id: string) => void db.delete(memories).where(eq(memories.id, id)).run(),
    clear: () => void db.delete(memories).run(),

    /** System-prompt block, capped so memory can't crowd out the conversation. */
    block(maxChars = 2000): string | null {
      const items = service.list();
      if (!items.length) return null;
      let out = 'Things the user asked you to remember (use when relevant, don’t recite them):';
      for (const m of items) {
        const line = `\n- ${m.content}`;
        if (out.length + line.length > maxChars) break;
        out += line;
      }
      return out;
    },

    /** "Remember that I prefer Python" → "I prefer Python" (nothing is saved until the user approves). */
    proposalFrom(text: string | undefined): string | null {
      const m = /^\s*(?:please\s+)?(?:remember|note|keep in mind)\s+(?:that\s+)?(.{3,300}?)[.!]?\s*$/i.exec(text ?? '');
      return m ? m[1]!.charAt(0).toUpperCase() + m[1]!.slice(1) : null;
    },

    /** Tool form: still asks the user ("execute" risk = approval prompt). */
    tool(): Tool<{ fact: string }> {
      return {
        name: 'remember',
        title: 'Save to memory',
        risk: 'execute',
        description: 'Save a short, lasting fact about the user or their preferences to memory (only when they ask you to remember something, or it is clearly useful long-term).',
        parameters: { type: 'object', properties: { fact: { type: 'string', description: 'One short sentence' } }, required: ['fact'] },
        async run({ fact }) {
          const f = String(fact).trim().slice(0, 500);
          if (!f) return { content: 'Nothing to remember.', isError: true };
          service.add(f);
          return { content: `Saved to memory: ${f}` };
        },
      };
    },
  };
  return service;
}

export type Memory = ReturnType<typeof createMemory>;

const monthKey = (d = new Date()) => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}`;

/** Spend and tokens by month, provider, model and chat. */
export function usageSummary(db: Db, budget: number | null): UsageSummary {
  const ms = sql`${usage.createdAt}`;
  const month = sql<string>`strftime('%Y-%m', ${ms} / 1000, 'unixepoch', 'localtime')`;
  const cost = sql<number>`coalesce(sum(${usage.costUsd}), 0)`;
  const tin = sql<number>`coalesce(sum(${usage.inputTokens}), 0)`;
  const tout = sql<number>`coalesce(sum(${usage.outputTokens}), 0)`;
  const count = sql<number>`count(*)`;
  const now = monthKey();

  const months = db.select({ key: month, costUsd: cost, inputTokens: tin, outputTokens: tout }).from(usage).groupBy(month).orderBy(desc(month)).limit(12).all();
  const current = db.select({ costUsd: cost, inputTokens: tin, outputTokens: tout, messages: count }).from(usage).where(sql`${month} = ${now}`).get();
  const inMonth = sql`${month} = ${now}`;
  return {
    month: { key: now, costUsd: current?.costUsd ?? 0, inputTokens: current?.inputTokens ?? 0, outputTokens: current?.outputTokens ?? 0, messages: current?.messages ?? 0 },
    months: months.reverse(),
    byProvider: db.select({ providerId: usage.providerId, costUsd: cost, tokens: sql<number>`${tin} + ${tout}`, messages: count }).from(usage).where(inMonth).groupBy(usage.providerId).orderBy(desc(cost)).all(),
    byModel: db
      .select({ model: sql<string>`${usage.providerId} || '/' || ${usage.modelId}`, costUsd: cost, tokens: sql<number>`${tin} + ${tout}`, messages: count })
      .from(usage)
      .where(inMonth)
      .groupBy(usage.providerId, usage.modelId)
      .orderBy(desc(cost), desc(count))
      .limit(12)
      .all(),
    byChat: db
      .select({ conversationId: usage.conversationId, title: conversations.title, costUsd: cost, tokens: sql<number>`${tin} + ${tout}` })
      .from(usage)
      .innerJoin(conversations, eq(usage.conversationId, conversations.id))
      .where(inMonth)
      .groupBy(usage.conversationId)
      .orderBy(desc(cost), desc(sql`${tin} + ${tout}`))
      .limit(8)
      .all()
      .map((r) => ({ ...r, conversationId: r.conversationId! })),
    budget,
  };
}

/**
 * A one-time warning when this month's spend passes 80% or 100% of the budget. `warned` is the last
 * alert's key ("2026-12:80"); each level warns once per month.
 */
export function budgetAlert(spent: number, budget: number | null, month: string, warned: string | null): { key: string; text: string } | null {
  if (!budget || budget <= 0) return null;
  const level = spent >= budget ? 100 : spent >= budget * 0.8 ? 80 : 0;
  const [warnedMonth, warnedLevel] = (warned ?? '').split(':');
  if (!level || (warnedMonth === month && Number(warnedLevel) >= level)) return null;
  const usd = (n: number) => `$${n.toFixed(2)}`;
  return {
    key: `${month}:${level}`,
    text: level === 100 ? `You've spent ${usd(spent)} this month, over your ${usd(budget)} budget.` : `You've spent ${usd(spent)} this month, ${Math.round((spent / budget) * 100)}% of your ${usd(budget)} budget.`,
  };
}
