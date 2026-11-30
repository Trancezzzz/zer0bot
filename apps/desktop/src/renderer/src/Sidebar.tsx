import { useEffect, useRef, useState } from 'react';
import { Plus, Search, Settings, X } from 'lucide-react';
import type { BotSummary } from '@zer0bot/core';
import { BotAvatar } from './BotAvatar';
import { setAppearance } from './appearance';

const isMac = navigator.userAgent.includes('Mac');

function relativeTime(ts: number | null): string {
  if (!ts) return '';
  const d = new Date(ts);
  const days = Math.floor((Date.now() - ts) / 86_400_000);
  if (days < 1 && d.getDate() === new Date().getDate()) return d.toLocaleTimeString([], { hour: 'numeric', minute: '2-digit' });
  if (days < 7) return d.toLocaleDateString([], { weekday: 'short' });
  return d.toLocaleDateString([], { month: 'short', day: 'numeric' });
}

export function Sidebar({
  bots,
  selectedId,
  onSelect,
  onNewBot,
  onSettings,
  searchSignal,
}: {
  bots: BotSummary[];
  selectedId: string | null;
  onSelect: (id: string) => void;
  onNewBot: () => void;
  onSettings: () => void;
  /** Increments when the "search" command fires. */
  searchSignal: number;
}) {
  const [query, setQuery] = useState('');
  const [searching, setSearching] = useState(false);
  const input = useRef<HTMLInputElement>(null);

  // Ctrl+K: open search (or refocus it if already open).
  const [seenSignal, setSeenSignal] = useState(searchSignal);
  if (searchSignal !== seenSignal) {
    setSeenSignal(searchSignal);
    setSearching(true);
  }
  useEffect(() => {
    if (searchSignal) input.current?.focus();
  }, [searchSignal]);

  const q = query.trim().toLowerCase();
  const matches = q
    ? bots.filter((b) => b.name.toLowerCase().includes(q) || b.lastMessage?.toLowerCase().includes(q))
    : bots;
  const pinned = q ? [] : matches.filter((b) => b.pinned);
  const rest = q ? matches : matches.filter((b) => !b.pinned);

  const closeSearch = () => {
    setSearching(false);
    setQuery('');
  };

  return (
    <nav aria-label="Bots" className="relative flex h-full shrink-0 flex-col border-r border-border bg-bg" style={{ width: 'var(--z-sidebar-w, 288px)' }}>
      <ResizeHandle />
      <div className={`drag flex h-12 shrink-0 items-center gap-1 pr-3 ${isMac ? 'pl-20' : 'pl-4'}`}>
        {searching ? (
          <div className="no-drag flex flex-1 items-center gap-2 rounded-full bg-surface-2 px-3 py-1.5">
            <Search size={14} className="text-muted" aria-hidden="true" />
            <input
              ref={input}
              autoFocus
              value={query}
              onChange={(e) => setQuery(e.target.value)}
              onKeyDown={(e) => e.key === 'Escape' && closeSearch()}
              placeholder="Search bots and chats"
              aria-label="Search bots and chats"
              className="w-full bg-transparent text-sm outline-none placeholder:text-muted"
            />
            <button type="button" onClick={closeSearch} aria-label="Close search" className="text-muted hover:text-fg">
              <X size={14} />
            </button>
          </div>
        ) : (
          <>
            <span className="flex-1 text-sm font-semibold tracking-tight">
              zer<span className="text-accent">0</span>bot
            </span>
            <IconButton label="Search (Ctrl+K)" onClick={() => setSearching(true)}>
              <Search size={16} />
            </IconButton>
            <IconButton label="New bot" onClick={onNewBot}>
              <Plus size={18} />
            </IconButton>
          </>
        )}
      </div>

      <div className="z-scroll min-h-0 flex-1 overflow-y-auto px-3 pb-3">
        {pinned.length > 0 && (
          <ul className="grid grid-cols-3 gap-1 pb-2 pt-1" aria-label="Pinned bots">
            {pinned.map((b) => (
              <li key={b.id}>
                <button
                  type="button"
                  onClick={() => onSelect(b.id)}
                  aria-current={b.id === selectedId ? 'true' : undefined}
                  className={`group flex w-full flex-col items-center gap-2 rounded-2xl px-1 pb-2.5 pt-3 transition-all duration-200 ${
                    b.id === selectedId ? 'bg-surface-2 shadow-[inset_0_0_0_1px_var(--z-border)]' : 'hover:bg-surface'
                  }`}
                >
                  <span className="z-tile-avatar">
                    <BotAvatar bot={b} size={56} pulse={b.streaming} />
                  </span>
                  <span className="line-clamp-2 text-center text-xs font-medium leading-tight">{b.name}</span>
                </button>
              </li>
            ))}
          </ul>
        )}

        <ul className="flex flex-col gap-0.5" aria-label={q ? 'Search results' : 'All bots'}>
          {rest.map((b, i) => (
            <li key={b.id} className="z-fade-up" style={{ animationDelay: `${i * 30}ms` }}>
              <button
                type="button"
                onClick={() => onSelect(b.id)}
                aria-current={b.id === selectedId ? 'true' : undefined}
                className={`flex w-full items-center gap-3 rounded-xl px-2 py-2 text-left transition-all duration-200 ${
                  b.id === selectedId ? 'bg-surface-2 shadow-[inset_0_0_0_1px_var(--z-border)]' : 'hover:bg-surface'
                }`}
              >
                <BotAvatar bot={b} size={36} pulse={b.streaming} />
                <span className="min-w-0 flex-1">
                  <span className="flex items-baseline gap-2">
                    <span className="truncate text-sm font-semibold">{b.name}</span>
                    <span className="ml-auto shrink-0 text-[0.6875rem] text-muted">{relativeTime(b.lastAt)}</span>
                  </span>
                  <span className="block truncate text-xs text-muted">
                    {b.streaming ? (
                      <span className="flex items-center gap-1 py-1" aria-label="Typing">
                        <span className="z-dot !h-1 !w-1" />
                        <span className="z-dot !h-1 !w-1" style={{ animationDelay: '150ms' }} />
                        <span className="z-dot !h-1 !w-1" style={{ animationDelay: '300ms' }} />
                      </span>
                    ) : (
                      (b.lastMessage ?? firstLine(b.systemPrompt))
                    )}
                  </span>
                </span>
              </button>
            </li>
          ))}
          {q && rest.length === 0 && <li className="px-2 py-6 text-center text-sm text-muted">No bots match “{query}”.</li>}
        </ul>
      </div>

      <div className="border-t border-border p-3">
        <button
          type="button"
          onClick={onSettings}
          className="flex w-full items-center gap-3 rounded-xl px-2 py-2 text-sm text-muted transition-colors duration-150 hover:bg-surface hover:text-fg"
        >
          <Settings size={16} aria-hidden="true" />
          Settings &amp; providers
        </button>
      </div>
    </nav>
  );
}

/** Tagline for bots with no messages yet: the instructions minus the "You are X." boilerplate. */
const firstLine = (s: string) => {
  const t = s.replace(/^you are [^,.]+[,.]?\s*/i, '').trim();
  return t ? t.charAt(0).toUpperCase() + t.slice(1) : 'No messages yet';
};

export function IconButton({ label, onClick, children }: { label: string; onClick: () => void; children: React.ReactNode }) {
  return (
    <button
      type="button"
      onClick={onClick}
      aria-label={label}
      title={label}
      className="no-drag inline-flex h-8 w-8 items-center justify-center rounded-full text-muted transition-colors duration-150 hover:bg-surface-2 hover:text-fg"
    >
      {children}
    </button>
  );
}

const MIN_W = 220;
const MAX_W = 480;
const DEFAULT_W = 288;

/** Drag (or arrow keys) to resize the sidebar; double-click resets. The width is saved. */
function ResizeHandle() {
  const [active, setActive] = useState(false);
  const root = document.documentElement;
  const current = () => parseInt(getComputedStyle(root).getPropertyValue('--z-sidebar-w')) || DEFAULT_W;
  const set = (w: number, save: boolean) => {
    const clamped = Math.round(Math.min(MAX_W, Math.max(MIN_W, w)));
    root.style.setProperty('--z-sidebar-w', `${clamped}px`);
    if (save) void setAppearance({ sidebarWidth: clamped });
    return clamped;
  };
  return (
    <div
      role="separator"
      aria-orientation="vertical"
      aria-label="Resize sidebar"
      aria-valuemin={MIN_W}
      aria-valuemax={MAX_W}
      aria-valuenow={current()}
      tabIndex={0}
      title="Drag to resize · double-click to reset"
      data-active={active || undefined}
      className="z-resize-handle no-drag absolute -right-1.5 top-0 z-20 h-full w-3"
      onPointerDown={(e) => {
        e.currentTarget.setPointerCapture(e.pointerId);
        setActive(true);
      }}
      onPointerMove={(e) => {
        // getBoundingClientRect is in zoomed CSS pixels, so this stays right at any app scale.
        if (active) set(e.clientX - (e.currentTarget.parentElement?.getBoundingClientRect().left ?? 0), false);
      }}
      onPointerUp={(e) => {
        if (!active) return;
        setActive(false);
        set(e.clientX - (e.currentTarget.parentElement?.getBoundingClientRect().left ?? 0), true);
      }}
      onDoubleClick={() => set(DEFAULT_W, true)}
      onKeyDown={(e) => {
        const step = e.shiftKey ? 48 : 16;
        if (e.key === 'ArrowLeft') set(current() - step, true);
        else if (e.key === 'ArrowRight') set(current() + step, true);
        else if (e.key === 'Home') set(MIN_W, true);
        else if (e.key === 'End') set(MAX_W, true);
        else if (e.key === 'Enter') set(DEFAULT_W, true);
        else return;
        e.preventDefault();
      }}
    />
  );
}
