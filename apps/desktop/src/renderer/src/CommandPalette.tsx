import { useEffect, useRef, useState } from 'react';
import { CornerDownLeft, Folder, MessageSquare, Search, type LucideIcon } from 'lucide-react';
import type { BotSummary, ChatHit, ProjectSummary } from '@zer0bot/core';
import { api } from './api';
import { BotAvatar } from './BotAvatar';
import { fuzzyScore } from './ModelPicker';

export interface PaletteCommand {
  id: string;
  label: string;
  /** Extra words to match, e.g. "preferences" for Settings. */
  keywords?: string;
  shortcut?: string;
  Icon: LucideIcon;
  run: () => void;
}

type Item =
  | { kind: 'command'; key: string; score: number; c: PaletteCommand }
  | { kind: 'bot'; key: string; score: number; b: BotSummary }
  | { kind: 'project'; key: string; score: number; p: ProjectSummary }
  | { kind: 'chat'; key: string; score: number; h: ChatHit };

const SECTION = { command: 'Actions', bot: 'Bots', project: 'Projects', chat: 'Chats' } as const;

/** Ctrl/⌘+K: jump to any action, bot, project or chat (chats are searched by title and message text). */
export function CommandPalette({
  commands,
  bots,
  onClose,
  onSelectBot,
  onOpenChat,
  onOpenProject,
}: {
  commands: PaletteCommand[];
  bots: BotSummary[];
  onClose: () => void;
  onSelectBot: (id: string) => void;
  onOpenChat: (botId: string, id: string) => void;
  onOpenProject: (p: ProjectSummary) => void;
}) {
  const dialog = useRef<HTMLDialogElement>(null);
  const list = useRef<HTMLUListElement>(null);
  const [query, setQuery] = useState('');
  const [active, setActive] = useState(0);
  const [chats, setChats] = useState<ChatHit[]>([]);
  const [projects, setProjects] = useState<ProjectSummary[]>([]);

  useEffect(() => {
    dialog.current?.showModal();
    void api.invoke('projects:list').then(setProjects);
  }, []);
  // Chat search runs in the main process (titles + message text); debounce typing.
  useEffect(() => {
    let live = true;
    const t = setTimeout(() => void api.invoke('conversations:search', { query, limit: 12 }).then((h) => live && setChats(h)), query ? 120 : 0);
    return () => {
      live = false;
      clearTimeout(t);
    };
  }, [query]);

  const q = query.trim();
  const score = (...texts: (string | undefined)[]) => {
    if (!q) return 0;
    const s = texts.flatMap((t) => (t ? [fuzzyScore(q, t)] : [])).filter((x): x is number => x !== null);
    return s.length ? Math.max(...s) : null;
  };
  const pick = <T,>(xs: T[], f: (x: T) => number | null, limit: number) =>
    xs.flatMap((x) => {
      const s = f(x);
      return s === null ? [] : [{ x, s }];
    }).sort((a, b) => b.s - a.s).slice(0, limit);

  const items: Item[] = [
    ...pick(commands, (c) => score(c.label, c.keywords), q ? 6 : 8).map(({ x, s }) => ({ kind: 'command' as const, key: `c-${x.id}`, score: s, c: x })),
    ...pick(bots, (b) => score(b.name), q ? 5 : 6).map(({ x, s }) => ({ kind: 'bot' as const, key: `b-${x.id}`, score: s, b: x })),
    ...pick(projects, (p) => score(p.name), 5).map(({ x, s }) => ({ kind: 'project' as const, key: `p-${x.id}`, score: s, p: x })),
    // Chats are already matched (and ranked by recency) by the main process.
    ...chats.map((h) => ({ kind: 'chat' as const, key: `h-${h.id}`, score: 0, h })),
  ];
  const sel = Math.min(active, Math.max(0, items.length - 1));

  const run = (it: Item | undefined) => {
    if (!it) return;
    onClose();
    if (it.kind === 'command') it.c.run();
    else if (it.kind === 'bot') onSelectBot(it.b.id);
    else if (it.kind === 'project') onOpenProject(it.p);
    else onOpenChat(it.h.botId, it.h.id);
  };

  useEffect(() => {
    list.current?.querySelector('[aria-selected="true"]')?.scrollIntoView({ block: 'nearest' });
  }, [sel]);

  let lastKind = '';
  return (
    <dialog
      ref={dialog}
      onClose={onClose}
      onClick={(e) => e.target === dialog.current && dialog.current.close()}
      aria-label="Command palette"
      className="z-pop-in mx-auto mt-[12vh] w-full max-w-xl overflow-hidden rounded-2xl border border-border bg-surface p-0 text-fg shadow-2xl backdrop:bg-black/50"
    >
      <div className="flex items-center gap-2 border-b border-border px-4 py-3">
        <Search size={16} className="shrink-0 text-muted" aria-hidden="true" />
        <input
          autoFocus
          role="combobox"
          aria-expanded="true"
          aria-controls="palette-list"
          aria-activedescendant={items[sel] ? `palette-${items[sel].key}` : undefined}
          value={query}
          onChange={(e) => {
            setQuery(e.target.value);
            setActive(0);
          }}
          onKeyDown={(e) => {
            if (e.key === 'ArrowDown') setActive((i) => Math.min(i + 1, items.length - 1));
            else if (e.key === 'ArrowUp') setActive((i) => Math.max(i - 1, 0));
            else if (e.key === 'Enter') run(items[sel]);
            else return;
            e.preventDefault();
          }}
          placeholder="Search chats, bots, projects and actions…"
          aria-label="Search chats, bots, projects and actions"
          className="w-full bg-transparent text-base outline-none placeholder:text-muted"
        />
      </div>
      <ul ref={list} id="palette-list" role="listbox" aria-label="Results" className="max-h-[52vh] overflow-y-auto p-1.5">
        {!items.length && <li className="px-3 py-8 text-center text-sm text-muted">Nothing matches “{query}”.</li>}
        {items.map((it, i) => {
          const heading = it.kind !== lastKind ? SECTION[it.kind] : null;
          lastKind = it.kind;
          return (
            <li key={it.key} role="presentation">
              {heading && <p className="px-3 pb-1 pt-2.5 text-[0.6875rem] font-medium uppercase tracking-wide text-muted">{heading}{it.kind === 'chat' && !q ? ' · recent' : ''}</p>}
              <div
                id={`palette-${it.key}`}
                role="option"
                aria-selected={i === sel}
                onMouseMove={() => i !== sel && setActive(i)}
                onClick={() => run(it)}
                className={`flex cursor-pointer items-center gap-3 rounded-xl px-3 py-2 text-sm ${i === sel ? 'bg-surface-2' : ''}`}
              >
                {it.kind === 'command' && <it.c.Icon size={16} className="shrink-0 text-muted" aria-hidden="true" />}
                {it.kind === 'bot' && <BotAvatar bot={it.b} size={22} />}
                {it.kind === 'project' && <Folder size={16} className="shrink-0 text-accent" aria-hidden="true" />}
                {it.kind === 'chat' && <MessageSquare size={16} className="shrink-0 text-muted" aria-hidden="true" />}
                <span className="min-w-0 flex-1 truncate">
                  {it.kind === 'command' ? it.c.label : it.kind === 'bot' ? it.b.name : it.kind === 'project' ? it.p.name : it.h.title}
                </span>
                {it.kind === 'chat' && <span className="shrink-0 text-xs text-muted">{it.h.botName}</span>}
                {it.kind === 'command' && it.c.shortcut && <kbd className="shrink-0 rounded-md border border-border px-1.5 py-0.5 font-sans text-[0.6875rem] text-muted">{it.c.shortcut}</kbd>}
                {i === sel && <CornerDownLeft size={13} className="shrink-0 text-muted" aria-hidden="true" />}
              </div>
            </li>
          );
        })}
      </ul>
    </dialog>
  );
}
