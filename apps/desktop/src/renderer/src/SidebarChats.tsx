import { useEffect, useRef, useState } from 'react';
import { Archive, ArchiveRestore, Check, ChevronRight, Folder, FolderInput, FolderPlus, House, MoreHorizontal, Pencil, Pin, PinOff, Plus, Settings2, SquarePen, Trash2 } from 'lucide-react';
import type { ChatHit, ConversationSummary, ModelGroup, ProjectSummary } from '@zer0bot/core';
import { api, useEvent } from './api';
import { Dialog, Field, inputClass } from './Dialog';
import { KnowledgePanel } from './Knowledge';
import { Skeleton } from './Ring';

const DAY = 86_400_000;
function group(ts: number): string {
  const startOfToday = new Date().setHours(0, 0, 0, 0);
  if (ts >= startOfToday) return 'Today';
  if (ts >= startOfToday - DAY) return 'Yesterday';
  if (ts >= startOfToday - 7 * DAY) return 'Last 7 days';
  return 'Older';
}

/** Reloads whenever bots/chats change anywhere (other windows, Quick Ask, imports). */
function useLive<T>(load: () => Promise<T>, deps: unknown[]): T | null {
  const [data, setData] = useState<T | null>(null);
  const [v, setV] = useState(0);
  useEvent('data:changed', (p) => p.scope === 'bots' && setV((n) => n + 1));
  useEffect(() => {
    let live = true;
    void load().then((d) => live && setData(d));
    return () => {
      live = false;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps -- `load` is recreated each render; deps + version drive reloads
  }, [...deps, v]);
  return data;
}

export const useProjects = () => useLive(() => api.invoke('projects:list'), []);

const rowClass = (active: boolean) =>
  `group flex items-center gap-1 rounded-lg pr-1 transition-colors duration-150 ${active ? 'bg-surface-2 text-fg' : 'text-muted hover:bg-surface hover:text-fg'}`;

/** "⋯" menu on a chat row: pin, rename, move to project, archive, delete. */
function ChatMenu({ chat, projects, onRename, onDeleted }: { chat: ConversationSummary; projects: ProjectSummary[]; onRename: () => void; onDeleted: () => void }) {
  const [open, setOpen] = useState(false);
  const [confirm, setConfirm] = useState(false);
  const root = useRef<HTMLDivElement>(null);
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
  const run = (fn: () => Promise<unknown>) => {
    setOpen(false);
    void fn();
  };
  const item = 'flex w-full items-center gap-2 rounded-md px-2 py-1.5 text-left text-sm hover:bg-surface-2';
  return (
    <div ref={root} className="relative">
      <button
        type="button"
        onClick={() => setOpen((o) => !o)}
        aria-label={`Options for ${chat.title}`}
        aria-expanded={open}
        className={`flex min-h-[24px] min-w-[24px] items-center justify-center rounded-md hover:bg-border hover:text-fg ${open ? 'opacity-100' : 'opacity-0 focus-visible:opacity-100 group-hover:opacity-100'}`}
      >
        <MoreHorizontal size={14} />
      </button>
      {open && (
        <div role="menu" className="z-popover absolute right-0 top-full z-30 mt-1 w-52 rounded-xl border border-border bg-surface/95 p-1 text-fg shadow-2xl backdrop-blur-xl">
          <button type="button" role="menuitem" className={item} onClick={() => run(() => api.invoke('conversations:pin', { conversationId: chat.id, pinned: !chat.pinned }))}>
            {chat.pinned ? <PinOff size={14} /> : <Pin size={14} />} {chat.pinned ? 'Unpin' : 'Pin'}
          </button>
          <button type="button" role="menuitem" className={item} onClick={() => { setOpen(false); onRename(); }}>
            <Pencil size={14} /> Rename
          </button>
          <div className="my-1 border-t border-border" />
          <p className="px-2 pb-0.5 pt-1 text-[0.6875rem] uppercase tracking-wide text-muted">Move to project</p>
          {projects.map((p) => (
            <button key={p.id} type="button" role="menuitem" className={item} onClick={() => run(() => api.invoke('conversations:setProject', { conversationId: chat.id, projectId: p.id }))}>
              <FolderInput size={14} /> <span className="truncate">{p.name}</span> {chat.project?.id === p.id && <Check size={13} className="ml-auto text-accent" />}
            </button>
          ))}
          {chat.project && (
            <button type="button" role="menuitem" className={item} onClick={() => run(() => api.invoke('conversations:setProject', { conversationId: chat.id, projectId: null }))}>
              <Folder size={14} /> Remove from project
            </button>
          )}
          {!projects.length && <p className="px-2 py-1 text-xs text-muted">No projects yet.</p>}
          <div className="my-1 border-t border-border" />
          <button type="button" role="menuitem" className={item} onClick={() => run(() => api.invoke('conversations:archive', { conversationId: chat.id, archived: !chat.archived }))}>
            {chat.archived ? <ArchiveRestore size={14} /> : <Archive size={14} />} {chat.archived ? 'Unarchive' : 'Archive'}
          </button>
          <button
            type="button"
            role="menuitem"
            className={`${item} text-red-400`}
            onClick={() => {
              if (!confirm) return setConfirm(true);
              run(() => api.invoke('conversations:delete', { conversationId: chat.id }).then(() => (localStorage.removeItem(`zer0bot.draft.${chat.id}`), onDeleted())));
            }}
          >
            <Trash2 size={14} /> {confirm ? 'Click again to delete' : 'Delete'}
          </button>
        </div>
      )}
    </div>
  );
}

function ChatRow({ chat, active, projects, onOpen, onDeleted }: { chat: ConversationSummary; active: boolean; projects: ProjectSummary[]; onOpen: () => void; onDeleted: () => void }) {
  const [renaming, setRenaming] = useState(false);
  if (renaming)
    return (
      <form
        className="flex items-center gap-1 px-1 py-0.5"
        onSubmit={(e) => {
          e.preventDefault();
          const title = new FormData(e.currentTarget).get('title')?.toString().trim();
          setRenaming(false);
          if (title) void api.invoke('conversations:rename', { conversationId: chat.id, title });
        }}
      >
        <input name="title" defaultValue={chat.title} autoFocus onBlur={() => setRenaming(false)} aria-label="Chat title" className="min-w-0 flex-1 rounded-md bg-surface-2 px-2 py-1 text-sm outline-none" />
      </form>
    );
  return (
    <div className={rowClass(active)}>
      <button type="button" onClick={onOpen} aria-current={active ? 'true' : undefined} className="flex min-w-0 flex-1 items-center gap-1.5 py-1.5 pl-2 text-left text-sm">
        {chat.pinned && <Pin size={11} className="shrink-0 text-accent" aria-label="Pinned" />}
        <span className="truncate">{chat.title}</span>
        {chat.localOnly && <House size={11} className="shrink-0" aria-label="Local only" />}
      </button>
      <ChatMenu chat={chat} projects={projects} onRename={() => setRenaming(true)} onDeleted={onDeleted} />
    </div>
  );
}

/** The selected bot's chats, grouped by date, with archived ones one click away. */
export function BotChats({ botId, botName, currentId, onOpen, onNewChat, onCurrentDeleted }: { botId: string; botName: string; currentId: string | null; onOpen: (id: string) => void; onNewChat: () => void; onCurrentDeleted: () => void }) {
  const [showArchived, setShowArchived] = useState(false);
  const chats = useLive(() => api.invoke('conversations:list', { botId }), [botId]);
  const archived = useLive(() => (showArchived ? api.invoke('conversations:list', { botId, archived: true }) : Promise.resolve([])), [botId, showArchived]);
  const projects = useProjects() ?? [];
  const groups = new Map<string, ConversationSummary[]>();
  for (const c of chats ?? []) {
    const g = c.pinned ? 'Pinned' : group(c.updatedAt);
    groups.set(g, [...(groups.get(g) ?? []), c]);
  }
  const row = (c: ConversationSummary) => (
    <li key={c.id}>
      <ChatRow chat={c} active={c.id === currentId} projects={projects} onOpen={() => onOpen(c.id)} onDeleted={() => c.id === currentId && onCurrentDeleted()} />
    </li>
  );
  return (
    <section aria-label={`Chats with ${botName}`} className="flex flex-col pb-2">
      <SectionHeader title={`Chats · ${botName}`} actionLabel="New chat" ActionIcon={SquarePen} onAction={onNewChat} />
      {chats === null && <div className="flex flex-col gap-1.5 px-2" role="status" aria-label="Loading chats">{[0, 1].map((i) => <Skeleton key={i} className="h-6" />)}</div>}
      {chats?.length === 0 && <p className="px-2 py-1.5 text-xs text-muted">No chats yet. Say hi below.</p>}
      {[...groups].map(([title, list]) => (
        <div key={title}>
          <h4 className="px-2 pb-0.5 pt-2 text-[0.625rem] font-medium uppercase tracking-wide text-muted">{title}</h4>
          <ul>{list.map(row)}</ul>
        </div>
      ))}
      <button type="button" onClick={() => setShowArchived((s) => !s)} aria-expanded={showArchived} className="mt-1 flex items-center gap-1.5 rounded-lg px-2 py-1 text-xs text-muted hover:text-fg">
        <ChevronRight size={12} className={`transition-transform duration-150 ${showArchived ? 'rotate-90' : ''}`} aria-hidden="true" /> Archived
      </button>
      {showArchived && (
        <ul aria-label="Archived chats">
          {archived?.length === 0 && <li className="px-2 py-1 text-xs text-muted">Nothing archived.</li>}
          {archived?.map(row)}
        </ul>
      )}
    </section>
  );
}

/** Projects: folders of chats (from any bot) with shared instructions and a default model. */
export function ProjectsSection({ currentId, models, onOpenChat, onNewChatIn }: { currentId: string | null; models: ModelGroup[]; onOpenChat: (botId: string, id: string) => void; onNewChatIn: (projectId: string) => void }) {
  const projects = useProjects();
  const [open, setOpen] = useState<Record<string, boolean>>({});
  const [editing, setEditing] = useState<ProjectSummary | 'new' | null>(null);
  return (
    <section aria-label="Projects" className="flex flex-col pb-2">
      <SectionHeader title="Projects" actionLabel="New project" ActionIcon={FolderPlus} onAction={() => setEditing('new')} />
      {projects?.length === 0 && <p className="px-2 py-1.5 text-xs text-muted">Group related chats, with shared instructions.</p>}
      <ul>
        {projects?.map((p) => (
          <li key={p.id}>
            <div className={rowClass(false)}>
              <button type="button" onClick={() => setOpen((o) => ({ ...o, [p.id]: !o[p.id] }))} aria-expanded={!!open[p.id]} className="flex min-w-0 flex-1 items-center gap-1.5 py-1.5 pl-1 text-left text-sm">
                <ChevronRight size={12} className={`shrink-0 transition-transform duration-150 ${open[p.id] ? 'rotate-90' : ''}`} aria-hidden="true" />
                <Folder size={14} className="shrink-0 text-accent" aria-hidden="true" />
                <span className="truncate">{p.name}</span>
                <span className="ml-auto shrink-0 text-[0.6875rem] text-muted">{p.chatCount || ''}</span>
              </button>
              <button type="button" onClick={() => onNewChatIn(p.id)} aria-label={`New chat in ${p.name}`} title="New chat in this project" className="flex min-h-[28px] min-w-[28px] items-center justify-center rounded-md opacity-0 hover:bg-border hover:text-fg focus-visible:opacity-100 group-hover:opacity-100">
                <Plus size={13} />
              </button>
              <button type="button" onClick={() => setEditing(p)} aria-label={`Edit ${p.name}`} title="Project settings" className="flex min-h-[28px] min-w-[28px] items-center justify-center rounded-md opacity-0 hover:bg-border hover:text-fg focus-visible:opacity-100 group-hover:opacity-100">
                <Settings2 size={13} />
              </button>
            </div>
            {open[p.id] && <ProjectChats projectId={p.id} currentId={currentId} onOpen={onOpenChat} />}
          </li>
        ))}
      </ul>
      {editing && <ProjectDialog project={editing === 'new' ? null : editing} models={models} onClose={() => setEditing(null)} />}
    </section>
  );
}

function ProjectChats({ projectId, currentId, onOpen }: { projectId: string; currentId: string | null; onOpen: (botId: string, id: string) => void }) {
  const chats = useLive(() => api.invoke('projects:conversations', { projectId }), [projectId]);
  return (
    <ul className="ml-5 border-l border-border pl-1">
      {chats?.length === 0 && <li className="px-2 py-1 text-xs text-muted">No chats yet. Use a chat’s ⋯ menu to move it here.</li>}
      {chats?.map((c: ChatHit) => (
        <li key={c.id}>
          <button type="button" onClick={() => onOpen(c.botId, c.id)} aria-current={c.id === currentId ? 'true' : undefined} className={`${rowClass(c.id === currentId)} w-full py-1.5 pl-2 text-left text-sm`}>
            <span className="truncate">{c.title}</span>
            <span className="ml-auto shrink-0 pl-2 text-[0.6875rem] text-muted">{c.botName}</span>
          </button>
        </li>
      ))}
    </ul>
  );
}

export function ProjectDialog({ project, models, onClose }: { project: ProjectSummary | null; models: ModelGroup[]; onClose: () => void }) {
  const [name, setName] = useState(project?.name ?? '');
  const [instructions, setInstructions] = useState(project?.instructions ?? '');
  const [defaultModel, setDefaultModel] = useState(project?.defaultModel ?? '');
  const [confirm, setConfirm] = useState(false);
  return (
    <Dialog title={project ? `Project: ${project.name}` : 'New project'} onClose={onClose}>
      <form
        className="flex flex-col gap-4"
        onSubmit={(e) => {
          e.preventDefault();
          void api.invoke('projects:save', { ...(project && { id: project.id }), name: name.trim(), instructions, defaultModel: defaultModel || null }).then(onClose);
        }}
      >
        <Field label="Name" htmlFor="project-name">
          <input id="project-name" required maxLength={60} value={name} onChange={(e) => setName(e.target.value)} placeholder="e.g. Website relaunch" className={inputClass} autoFocus />
        </Field>
        <Field label="Shared instructions" htmlFor="project-instructions" hint="Added to every chat in this project, on top of the bot’s own instructions.">
          <textarea id="project-instructions" rows={5} value={instructions} onChange={(e) => setInstructions(e.target.value)} placeholder="Context, goals, tone, constraints…" className={`${inputClass} resize-y`} />
        </Field>
        <Field label="Default model" htmlFor="project-model" hint="Used in this project’s chats unless you pick another.">
          <select id="project-model" value={defaultModel} onChange={(e) => setDefaultModel(e.target.value)} className={inputClass}>
            <option value="">Bot’s default</option>
            {models.map((g) => (
              <optgroup key={g.providerId} label={g.providerName}>
                {g.models.map((m) => <option key={m.id} value={`${g.providerId}/${m.id}`}>{m.displayName}</option>)}
              </optgroup>
            ))}
          </select>
        </Field>
        <div className="flex items-center gap-2">
          {project && (
            <button type="button" onClick={() => (confirm ? void api.invoke('projects:delete', { id: project.id }).then(onClose) : setConfirm(true))} className="rounded-full px-3 py-2 text-sm text-red-400 hover:bg-red-500/10">
              {confirm ? 'Click again: delete project (chats are kept)' : 'Delete project'}
            </button>
          )}
          <span className="flex-1" />
          <button type="submit" className="rounded-full bg-fg px-4 py-2 text-sm font-semibold text-bg">{project ? 'Save' : 'Create project'}</button>
        </div>
      </form>
      {project && (
        <section aria-label="Shared files" className="mt-6 border-t border-border pt-4">
          <h3 className="mb-2 text-sm font-medium">Shared files</h3>
          <KnowledgePanel botId={project.id} project />
        </section>
      )}
    </Dialog>
  );
}

function SectionHeader({ title, actionLabel, ActionIcon, onAction }: { title: string; actionLabel: string; ActionIcon: typeof Plus; onAction: () => void }) {
  return (
    <div className="flex items-center gap-1 px-2 pb-1 pt-3">
      <h3 className="min-w-0 flex-1 truncate text-[0.6875rem] font-semibold uppercase tracking-wide text-muted">{title}</h3>
      <button type="button" onClick={onAction} aria-label={actionLabel} title={actionLabel} className="flex min-h-[24px] min-w-[24px] items-center justify-center rounded-md text-muted hover:bg-surface-2 hover:text-fg">
        <ActionIcon size={14} />
      </button>
    </div>
  );
}
