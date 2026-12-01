import { useCallback, useState } from 'react';
import { FileText, Loader2, X } from 'lucide-react';
import { IMAGE_TYPES, MAX_IMAGE_BYTES, type AttachmentInput, type StoredPart } from '@zer0bot/core';
import { api } from './api';

export type PendingAttachment = AttachmentInput & { key: string; preview?: string };

/** Whether the chosen model can see images, and a one-click switch to one that can. */
export interface VisionCheck {
  ok: boolean;
  model: string;
  switchTo: { name: string; apply: () => void } | null;
}

const MAX_DOC_BYTES = 30 * 1024 * 1024;

const toBase64 = (file: Blob) =>
  new Promise<string>((resolve, reject) => {
    const r = new FileReader();
    r.onload = () => resolve(String(r.result).split(',')[1] ?? '');
    r.onerror = () => reject(r.error ?? new Error('Could not read file'));
    r.readAsDataURL(file);
  });

/**
 * Big photos and 4K screenshots: scale to at most 2048 px on the long side (what vision models
 * use anyway) and re-encode, so they fit the size limit instead of being rejected. GIFs stay as is.
 */
async function fitImage(file: File): Promise<Blob> {
  if (file.type === 'image/gif') return file;
  const bmp = await createImageBitmap(file).catch(() => null);
  if (!bmp) return file;
  const scale = Math.min(1, 2048 / Math.max(bmp.width, bmp.height));
  if (scale === 1 && file.size <= MAX_IMAGE_BYTES) return file;
  const canvas = new OffscreenCanvas(Math.round(bmp.width * scale), Math.round(bmp.height * scale));
  canvas.getContext('2d')!.drawImage(bmp, 0, 0, canvas.width, canvas.height);
  bmp.close();
  const png = await canvas.convertToBlob({ type: 'image/png' });
  return png.size <= MAX_IMAGE_BYTES ? png : canvas.convertToBlob({ type: 'image/jpeg', quality: 0.85 });
}

const cleanError = (err: unknown) => (err instanceof Error ? err.message : String(err)).replace(/^Error invoking remote method '[^']+': (Error: )?/, '');

/** Attachment list for a composer: images inline (vision), documents as extracted text. */
export function useAttachments() {
  const [items, setItems] = useState<PendingAttachment[]>([]);
  const [busy, setBusy] = useState(0);
  const [error, setError] = useState<string | null>(null);

  const add = useCallback(async (files: File[]) => {
    setError(null);
    for (const file of files) {
      setBusy((n) => n + 1);
      try {
        if ((IMAGE_TYPES as readonly string[]).includes(file.type)) {
          const img = await fitImage(file);
          if (img.size > MAX_IMAGE_BYTES) throw new Error(`${file.name} is over 10 MB`);
          const data = await toBase64(img);
          const mimeType = img.type as (typeof IMAGE_TYPES)[number];
          setItems((xs) => [...xs, { key: crypto.randomUUID(), type: 'image', name: file.name || 'image.png', mimeType, data, preview: `data:${mimeType};base64,${data}` }]);
        } else {
          if (file.size > MAX_DOC_BYTES) throw new Error(`${file.name} is over 30 MB`);
          const { text, truncated } = await api.invoke('files:extract', { name: file.name, mimeType: file.type, data: await toBase64(file) });
          if (!text.trim()) throw new Error(`${file.name} has no readable text`);
          setItems((xs) => [...xs, { key: crypto.randomUUID(), type: 'file', name: truncated ? `${file.name} (truncated)` : file.name, mimeType: file.type || 'text/plain', text }]);
        }
      } catch (err) {
        setError(cleanError(err));
      } finally {
        setBusy((n) => n - 1);
      }
    }
  }, []);

  const addImage = useCallback((img: { name: string; mimeType: 'image/png'; data: string }) => {
    setItems((xs) => [...xs, { key: crypto.randomUUID(), type: 'image', ...img, preview: `data:${img.mimeType};base64,${img.data}` }]);
  }, []);

  const remove = (key: string) => setItems((xs) => xs.filter((x) => x.key !== key));
  const clear = () => setItems([]);
  /** Strip UI-only fields before sending over IPC. */
  const payload = (): AttachmentInput[] =>
    items.map((a) => (a.type === 'image' ? { type: 'image', name: a.name, mimeType: a.mimeType, data: a.data } : { type: 'file', name: a.name, mimeType: a.mimeType, text: a.text }));

  return { items, busy: busy > 0, error, setError, add, addImage, remove, clear, payload };
}

export type Attachments = ReturnType<typeof useAttachments>;

export function AttachmentTray({ a, vision }: { a: Attachments; vision?: VisionCheck }) {
  if (!a.items.length && !a.busy && !a.error) return null;
  const blind = vision && !vision.ok && a.items.some((x) => x.type === 'image');
  return (
    <div className="flex flex-wrap items-center gap-2 px-2 pb-1 pt-1">
      {a.items.map((x) => (
        <span key={x.key} className="z-pop-in group relative flex items-center gap-2 rounded-xl border border-border bg-surface px-2 py-1.5 text-xs">
          {x.type === 'image' ? (
            <img src={x.preview} alt="" className="h-9 w-9 rounded-lg object-cover" />
          ) : (
            <FileText size={16} className="text-muted" aria-hidden="true" />
          )}
          <span className="max-w-40 truncate">{x.name}</span>
          <button type="button" onClick={() => a.remove(x.key)} aria-label={`Remove ${x.name}`} className="rounded-full p-0.5 text-muted hover:bg-surface-2 hover:text-fg">
            <X size={12} />
          </button>
        </span>
      ))}
      {a.busy && (
        <span className="flex items-center gap-1.5 text-xs text-muted">
          <Loader2 size={13} className="animate-spin" aria-hidden="true" /> Reading…
        </span>
      )}
      {a.error && (
        <span role="alert" className="text-xs text-red-400">
          {a.error}
        </span>
      )}
      {blind && (
        <span role="alert" className="flex items-center gap-2 text-xs text-amber-400">
          {vision.model} can’t see images.
          {vision.switchTo ? (
            <button type="button" onClick={vision.switchTo.apply} className="rounded-full border border-amber-400/40 px-2 py-0.5 hover:bg-amber-400/10">
              Use {vision.switchTo.name}
            </button>
          ) : (
            <span className="text-muted">Connect a model with the 👁 badge.</span>
          )}
        </span>
      )}
    </div>
  );
}

/** Image thumbnails and file chips shown inside a sent user message. */
export function MessageAttachments({ parts }: { parts: StoredPart[] }) {
  const images = parts.filter((p): p is Extract<StoredPart, { type: 'image_ref' }> => p.type === 'image_ref');
  const files = parts.filter((p): p is Extract<StoredPart, { type: 'file' }> => p.type === 'file');
  if (!images.length && !files.length) return null;
  const ext: Record<string, string> = { 'image/png': 'png', 'image/jpeg': 'jpg', 'image/webp': 'webp', 'image/gif': 'gif' };
  return (
    <div className="flex flex-wrap justify-end gap-2">
      {images.map((p) => (
        <img
          key={p.attachmentId}
          src={`zfile://${p.attachmentId}.${ext[p.mimeType] ?? 'png'}`}
          alt={p.name}
          className="h-40 min-w-24 max-w-64 rounded-2xl border border-border bg-surface-2 object-cover [image-rendering:auto]"
        />
      ))}
      {files.map((p, i) => (
        <span key={i} className="flex items-center gap-2 rounded-2xl border border-border bg-surface-2 px-3 py-2 text-xs" title={`${p.text.length.toLocaleString()} characters`}>
          <FileText size={15} className="text-muted" aria-hidden="true" />
          <span className="max-w-52 truncate">{p.name}</span>
        </span>
      ))}
    </div>
  );
}

/**
 * Pulls files out of a drag/drop or paste event. Screenshots and images copied from a browser often
 * arrive only as clipboard items (and always as "image.png"), so read those too and name them.
 */
export function filesFrom(dt: DataTransfer | null): File[] {
  if (!dt) return [];
  const files = Array.from(dt.files);
  if (!files.length) for (const item of Array.from(dt.items)) if (item.kind === 'file') files.push(...[item.getAsFile()].filter((f): f is File => !!f));
  const stamp = new Date().toTimeString().slice(0, 8).replace(/:/g, '');
  return files.map((f, i) =>
    f.type.startsWith('image/') && (!f.name || f.name === 'image.png') ? new File([f], `pasted-${stamp}${i ? `-${i + 1}` : ''}.${f.type.split('/')[1] ?? 'png'}`, { type: f.type }) : f,
  );
}
