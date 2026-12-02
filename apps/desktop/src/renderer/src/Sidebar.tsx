import { useState } from 'react';
import { Plus, Search, Settings, SquarePen } from 'lucide-react';
import type { BotSummary, ModelGroup } from '@zer0bot/core';
import { BotChats, ProjectsSection } from './SidebarChats';
import { BotAvatar } from './BotAvatar';
import { setAppearance } from './appearance';

const isMac = navigator.userAgent.includes('Mac');

export function Sidebar({
  bots,
  selectedId,
  onSelect,
  onNewBot,
  onSettings,
  onSearch,
  conversationId,
  models,
  onOpenChat,
  onNewChat,
  onNewChatIn,
  onCurrentDeleted,
}: {
  bots: BotSummary[];
  selectedId: string | null;
  onSelect: (id: string) => void;
  onNewBot: () => void;
  onSettings: () => void;
  /** Opens the command palette (Ctrl+K). */
  onSearch: () => void;
  conversationId: string | null;
  models: ModelGroup[];
  onOpenChat: (botId: string, id: string) => void;
  onNewChat: () => void;
  onNewChatIn: (projectId: string) => void;
  onCurrentDeleted: () => void;
}) {
  const selected = bots.find((b) => b.id === selectedId);
  // Pinned bots first; each is one tap to start chatting with it.
  const ordered = [...bots.filter((b) => b.pinned), ...bots.filter((b) => !b.pinned)];

  return (
    <nav aria-label="Sidebar" className="relative flex h-full shrink-0 flex-col border-r border-border bg-bg" style={{ width: 'var(--z-sidebar-w, 288px)' }}>
      <ResizeHandle />
      <div className={`drag flex h-12 shrink-0 items-center gap-1 pr-3 ${isMac ? 'pl-20' : 'pl-4'}`}>
        <span className="flex-1 text-sm font-semibold tracking-tight">
          zer<span className="text-accent">0</span>bot
        </span>
      </div>

      <div className="flex flex-col gap-0.5 px-3 pb-2">
        <NavRow icon={<SquarePen size={16} />} label="New chat" hint={isMac ? '⌘N' : 'Ctrl+N'} onClick={onNewChat} />
        <NavRow icon={<Search size={16} />} label="Search" hint={isMac ? '⌘K' : 'Ctrl+K'} onClick={onSearch} />
      </div>

      <div className="z-scroll min-h-0 flex-1 overflow-y-auto px-3 pb-3">
        <section aria-label="Bots" className="pb-1">
          <h3 className="px-2 pb-1.5 pt-2 text-[0.6875rem] font-semibold uppercase tracking-wide text-muted">Bots</h3>
          <ul className="flex flex-wrap gap-1.5 px-1">
            {ordered.map((b) => (
              <li key={b.id}>
                <button
                  type="button"
                  onClick={() => onSelect(b.id)}
                  aria-current={b.id === selectedId ? 'true' : undefined}
                  aria-label={b.name}
                  title={b.name}
                  className={`flex rounded-full p-0.5 transition-shadow duration-150 ${b.id === selectedId ? 'shadow-[0_0_0_2px_var(--z-accent)]' : 'hover:shadow-[0_0_0_2px_var(--z-border)]'}`}
                >
                  <BotAvatar bot={b} size={32} pulse={b.streaming} />
                </button>
              </li>
            ))}
            <li>
              <button type="button" onClick={onNewBot} aria-label="New bot" title="New bot" className="flex h-9 w-9 items-center justify-center rounded-full border border-dashed border-border text-muted transition-colors duration-150 hover:border-accent hover:text-fg">
                <Plus size={16} />
              </button>
            </li>
          </ul>
          {selected && (
            <p className="truncate px-2 pt-1.5 text-xs text-muted">
              New chats go to <span className="font-medium text-fg">{selected.name}</span>
            </p>
          )}
        </section>
        <ProjectsSection currentId={conversationId} models={models} onOpenChat={onOpenChat} onNewChatIn={onNewChatIn} />
        <BotChats title="History" currentId={conversationId} onOpen={(c) => c.botId && onOpenChat(c.botId, c.id)} onCurrentDeleted={onCurrentDeleted} />
      </div>

      <div className="border-t border-border p-3">
        <NavRow icon={<Settings size={16} />} label="Settings & providers" hint={isMac ? '⌘,' : 'Ctrl+,'} onClick={onSettings} />
      </div>
    </nav>
  );
}

function NavRow({ icon, label, hint, onClick }: { icon: React.ReactNode; label: string; hint?: string; onClick: () => void }) {
  return (
    <button
      type="button"
      onClick={onClick}
      className="group flex w-full items-center gap-3 rounded-xl px-2 py-2 text-sm text-muted transition-colors duration-150 hover:bg-surface hover:text-fg"
    >
      <span aria-hidden="true">{icon}</span>
      <span className="flex-1 text-left">{label}</span>
      {hint && <kbd className="font-sans text-[0.6875rem] text-muted opacity-0 transition-opacity duration-150 group-hover:opacity-100">{hint}</kbd>}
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
