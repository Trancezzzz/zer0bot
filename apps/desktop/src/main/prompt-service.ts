import { desc, eq } from 'drizzle-orm';
import type { PromptInput, SavedPrompt } from '@zer0bot/core';
import type { Db } from './db';
import { prompts } from './db/schema';

const STARTERS: PromptInput[] = [
  { name: 'Summarise', body: 'Summarise the following in {{length}} bullet points for {{audience}}:\n\n{{text}}', tags: ['writing'], favorite: true },
  { name: 'Code review', body: 'Review this {{language}} code. List bugs first, then risky patterns, then small improvements.\n\n```\n{{code}}\n```', tags: ['code'], favorite: true },
  { name: 'Explain like I’m new', body: 'Explain {{topic}} to someone new to it. Use one concrete example and avoid jargon.', tags: ['learning'] },
  { name: 'Reply to email', body: 'Draft a {{tone}} reply to this email. Keep it under {{words}} words.\n\n{{email}}', tags: ['writing'] },
];

const row = (r: typeof prompts.$inferSelect): SavedPrompt => ({
  id: r.id, name: r.name, body: r.body, tags: r.tags ?? [], favorite: r.favorite, updatedAt: r.updatedAt.getTime(),
});

export function createPromptService(db: Db) {
  return {
    seed() {
      if (db.select({ id: prompts.id }).from(prompts).limit(1).get()) return;
      for (const p of STARTERS) db.insert(prompts).values(p).run();
    },
    list: (): SavedPrompt[] => db.select().from(prompts).orderBy(desc(prompts.favorite), desc(prompts.updatedAt)).all().map(row),
    create: (p: PromptInput) => ({ id: db.insert(prompts).values(p).returning({ id: prompts.id }).get().id }),
    update: ({ id, ...p }: Partial<PromptInput> & { id: string }) => void db.update(prompts).set({ ...p, updatedAt: new Date() }).where(eq(prompts.id, id)).run(),
    delete: (id: string) => void db.delete(prompts).where(eq(prompts.id, id)).run(),
  };
}
