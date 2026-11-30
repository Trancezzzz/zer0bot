import { asc, desc, eq } from 'drizzle-orm';
import type { CanvasDoc, CanvasVersion } from '@zer0bot/core';
import type { Db } from './db';
import { canvasDocs, canvasVersions } from './db/schema';

/** Canvas documents per conversation; every save is a new version (nothing is overwritten). */
export function createCanvasService(db: Db) {
  const latest = (docId: string) => db.select().from(canvasVersions).where(eq(canvasVersions.docId, docId)).orderBy(desc(canvasVersions.createdAt)).get();
  const toDoc = (d: typeof canvasDocs.$inferSelect): CanvasDoc => {
    const v = latest(d.id);
    return { id: d.id, conversationId: d.conversationId, title: d.title, lang: d.lang, content: v?.content ?? '', versionId: v?.id ?? null, updatedAt: d.updatedAt.getTime() };
  };
  const service = {
    list: (conversationId: string): CanvasDoc[] =>
      db.select().from(canvasDocs).where(eq(canvasDocs.conversationId, conversationId)).orderBy(desc(canvasDocs.updatedAt)).all().map(toDoc),
    get(id: string): CanvasDoc | null {
      const d = db.select().from(canvasDocs).where(eq(canvasDocs.id, id)).get();
      return d ? toDoc(d) : null;
    },
    create(input: { conversationId: string; title: string; lang: string; content: string }): CanvasDoc {
      const d = db.insert(canvasDocs).values({ conversationId: input.conversationId, title: input.title, lang: input.lang }).returning().get();
      db.insert(canvasVersions).values({ docId: d.id, content: input.content, note: 'Created' }).run();
      return toDoc(d);
    },
    /** Saves a new version unless the content is unchanged. */
    save(docId: string, content: string, note: string | null, title?: string): CanvasDoc {
      if (latest(docId)?.content !== content) {
        // Versions created in the same millisecond still sort correctly.
        const prev = latest(docId)?.createdAt.getTime() ?? 0;
        db.insert(canvasVersions).values({ docId, content, note, createdAt: new Date(Math.max(Date.now(), prev + 1)) }).run();
      }
      db.update(canvasDocs).set({ updatedAt: new Date(), ...(title && { title }) }).where(eq(canvasDocs.id, docId)).run();
      return service.get(docId)!;
    },
    versions: (docId: string): CanvasVersion[] =>
      db.select().from(canvasVersions).where(eq(canvasVersions.docId, docId)).orderBy(asc(canvasVersions.createdAt)).all().map((v) => ({ id: v.id, content: v.content, note: v.note, createdAt: v.createdAt.getTime() })),
    delete: (docId: string) => void db.delete(canvasDocs).where(eq(canvasDocs.id, docId)).run(),
  };
  return service;
}

export type CanvasService = ReturnType<typeof createCanvasService>;
