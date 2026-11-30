import { useEffect, useRef, useState } from 'react';
import { Check, History, House, Pencil, Pin, PinOff, Trash2 } from 'lucide-react';
import type { ConversationSummary } from '@zer0bot/core';
import { api, useEvent } from './api';
import { Skeleton } from './Ring';

const DAY = 86_400_000;

function group(ts: number): string {
  const startOfToday = new Date().setHours(0, 0, 0, 0);
  if (ts >= startOfToday) return 'Today';
  if (ts >= startOfToday - DAY) return 'Yesterday';
  if (ts >= startOfToday - 7 * DAY) return 'Last 7 days';
  return 'Older';
}

/** A bot's past chats, grouped Pinned / Today / Yesterday / Last 7 days / Older. */
export function HistoryMenu({ botId, currentId, onOpen, onCurrentDeleted }: { botId: string; currentId: string | null; onOpen: (id: string) => void; onCurrentDeleted: () => void }) {
  const [open, setOpen] = useState(false);
  const [items, setItems] = useState<ConversationSummary[] | null>(null);
  const [renaming, setRenaming] = useState<string | null>(null);
  const [confirmDelete, setConfirmDelete] = useState<string | null>(null);
  const root = useRef<HTMLDivElement>(null);

  const load = () => void api.invoke('conversations:list', { botId }).then(setItems);
  useEvent('data:changed', () => open && load());

  useEffect(() => {
    if (!open) return;
    const close = (e: MouseEvent) => !root.current?.contains(e.target as Node) && setOpen(false);
    const esc = (e: KeyboardEvent) => e.key === 'Escape' && setOpen(false);
    document.addEventListener('mousedown', close);
    document.addEventListener('keydown', esc);
    return () => {
      document.removeEventListener('mousedown', close);
      document.removeEventListener('keydown', esc);
    };
  }, [open]);

  const groups = new Map<string, ConversationSummary[]>();
  for (const c of items ?? []) {
    const g = c.pinned ? 'Pinned' : group(c.updatedAt);
    groups.set(g, [...(groups.get(g) ?? []), c]);
  }

  const act = async (fn: () => Promise<unknown>) => {
    await fn();
    load();
  };

  return (
    <div ref={root} className="no-drag relative">
      <button
        type="button"
        onClick={() => {
          if (!open) load();
          setOpen((o) => !o);
        }}
        aria-label="Chat history"
        aria-expanded={open}
        title="Chat history"
        className="inline-flex h-8 w-8 items-center justify-center rounded-full text-muted transition-colors duration-150 hover:bg-surface-2 hover:text-fg"
      >
        <History size={16} />
      </button>
      {open && (
        <div className="z-popover absolute right-0 top-full z-20 mt-1 w-80 overflow-hidden rounded-2xl border border-border bg-surface/95 shadow-2xl backdrop-blur-xl">
          <div className="max-h-96 overflow-y-auto py-1">
            {items === null && (
              <div className="flex flex-col gap-2 p-3" role="status" aria-label="Loading chats">
                {[0, 1, 2].map((i) => (
                  <Skeleton key={i} className="h-7" />
                ))}
              </div>
            )}
            {items?.length === 0 && <p className="px-4 py-6 text-center text-sm text-muted">No past chats with this bot yet.</p>}
            {[...groups].map(([title, list]) => (
              <section key={title} aria-label={title}>
                <h3 className="px-3 pb-1 pt-2 text-[0.6875rem] font-medium uppercase tracking-wide text-muted">{title}</h3>
                <ul>
                  {list.map((c) => (
                    <li key={c.id} className={`group flex items-center gap-1 px-2 ${c.id === currentId ? 'bg-surface-2' : 'hover:bg-surface-2'}`}>
                      {renaming === c.id ? (
                        <form
                          className="flex flex-1 items-center gap-1 py-1"
                          onSubmit={(e) => {
                            e.preventDefault();
                            const title = new FormData(e.currentTarget).get('title')?.toString().trim();
                            setRenaming(null);
                            if (title) void act(() => api.invoke('conversations:rename', { conversationId: c.id, title }));
                          }}
                        >
                          <input name="title" defaultValue={c.title} autoFocus aria-label="Chat title" className="flex-1 rounded-md bg-bg px-2 py-1 text-sm outline-none" />
                          <button type="submit" aria-label="Save title" className="p-1 text-muted hover:text-fg"><Check size={13} /></button>
                        </form>
                      ) : (
                        <>
                          <button
                            type="button"
                            onClick={() => {
                              onOpen(c.id);
                              setOpen(false);
                            }}
                            className="flex min-w-0 flex-1 items-center gap-2 py-2 pl-1 text-left text-sm"
                          >
                            <span className="truncate">{c.title}</span>
                            {c.localOnly && <House size={12} className="shrink-0 text-muted" role="img" aria-label="Local only" />}
                          </button>
                          <span className="flex shrink-0 gap-0.5 text-muted opacity-0 group-focus-within:opacity-100 group-hover:opacity-100">
                            <IconBtn label={c.pinned ? 'Unpin' : 'Pin'} onClick={() => void act(() => api.invoke('conversations:pin', { conversationId: c.id, pinned: !c.pinned }))}>
                              {c.pinned ? <PinOff size={13} /> : <Pin size={13} />}
                            </IconBtn>
                            <IconBtn label="Rename" onClick={() => setRenaming(c.id)}>
                              <Pencil size={13} />
                            </IconBtn>
                            <IconBtn
                              label={confirmDelete === c.id ? 'Click again to delete' : 'Delete'}
                              danger={confirmDelete === c.id}
                              onClick={() => {
                                if (confirmDelete !== c.id) return setConfirmDelete(c.id);
                                setConfirmDelete(null);
                                void act(() => api.invoke('conversations:delete', { conversationId: c.id })).then(() => c.id === currentId && onCurrentDeleted());
                              }}
                            >
                              <Trash2 size={13} />
                            </IconBtn>
                          </span>
                        </>
                      )}
                    </li>
                  ))}
                </ul>
              </section>
            ))}
          </div>
        </div>
      )}
    </div>
  );
}

function IconBtn({ label, onClick, danger, children }: { label: string; onClick: () => void; danger?: boolean; children: React.ReactNode }) {
  return (
    <button type="button" onClick={onClick} aria-label={label} title={label} className={`rounded p-1 ${danger ? 'text-red-400' : 'hover:text-fg'}`}>
      {children}
    </button>
  );
}
