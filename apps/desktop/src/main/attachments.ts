import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { IMAGE_TYPES, MAX_IMAGE_BYTES, type ContentPart, type StoredPart } from '@zer0bot/core';

const EXT: Record<string, string> = { 'image/png': 'png', 'image/jpeg': 'jpg', 'image/webp': 'webp', 'image/gif': 'gif' };
const ID = /^[0-9a-f-]{36}$/;

/** Image attachments live as files in <userData>/attachments, referenced from messages by id. */
export function createAttachmentStore(dir: string) {
  mkdirSync(dir, { recursive: true });
  const path = (id: string, mimeType: string) => {
    if (!ID.test(id) || !EXT[mimeType]) throw new Error('Invalid attachment');
    return join(dir, `${id}.${EXT[mimeType]}`);
  };

  return {
    dir,
    saveImage(name: string, mimeType: string, base64: string): Extract<StoredPart, { type: 'image_ref' }> {
      if (!(IMAGE_TYPES as readonly string[]).includes(mimeType)) throw new Error(`Unsupported image type: ${mimeType}`);
      const bytes = Buffer.from(base64, 'base64');
      if (bytes.length > MAX_IMAGE_BYTES) throw new Error('Image is larger than 10 MB');
      const attachmentId = crypto.randomUUID();
      writeFileSync(path(attachmentId, mimeType), bytes);
      return { type: 'image_ref', attachmentId, mimeType, name };
    },

    /** Turns stored parts into request parts (image refs → inline base64). Missing files are skipped. */
    resolve(parts: StoredPart[]): ContentPart[] {
      const out: ContentPart[] = [];
      for (const p of parts) {
        if (p.type === 'image_ref') {
          try {
            out.push({ type: 'image', mimeType: p.mimeType, data: readFileSync(path(p.attachmentId, p.mimeType)).toString('base64') });
          } catch {
            /* deleted from disk: send the rest of the message */
          }
        } else if (p.type !== 'error' && p.type !== 'notice') out.push(p);
      }
      return out;
    },

    /** Serves `zfile://<id>.<ext>` for <img> tags. Only well-formed ids inside the folder. */
    async serve(url: string): Promise<Response> {
      const m = /^zfile:\/\/([0-9a-f-]{36})\.(png|jpg|webp|gif)$/.exec(url.replace(/\/$/, ''));
      if (!m) return new Response('Not found', { status: 404 });
      const mime = Object.entries(EXT).find(([, e]) => e === m[2])![0];
      try {
        return new Response(readFileSync(path(m[1]!, mime)), { headers: { 'content-type': mime, 'cache-control': 'max-age=31536000, immutable' } });
      } catch {
        return new Response('Not found', { status: 404 });
      }
    },
  };
}

export type AttachmentStore = ReturnType<typeof createAttachmentStore>;
export const attachmentUrl = (p: { attachmentId: string; mimeType: string }) => `zfile://${p.attachmentId}.${EXT[p.mimeType] ?? 'png'}`;
