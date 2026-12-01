import { lazy, Suspense, useEffect, useState } from 'react';
import type { ProjectSummary, SavedPrompt } from '@zer0bot/core';
import { CommandPalette, type PaletteCommand } from './CommandPalette';
import { ProjectDialog } from './SidebarChats';
import { api, useBots, useEvent, useModels } from './api';
import { ChatPane } from './ChatPane';
import { Ring, Skeleton } from './Ring';
import type { SettingsTab } from './SettingsDialog';

// Dialogs load on first use, keeping the startup bundle small.
const BotEditor = lazy(() => import('./BotEditor').then((m) => ({ default: m.BotEditor })));
const Onboarding = lazy(() => import('./Onboarding').then((m) => ({ default: m.Onboarding })));
const PromptLibrary = lazy(() => import('./PromptLibrary').then((m) => ({ default: m.PromptLibrary })));
const SettingsDialog = lazy(() => import('./SettingsDialog').then((m) => ({ default: m.SettingsDialog })));
const ShortcutsDialog = lazy(() => import('./HelpDialogs').then((m) => ({ default: m.ShortcutsDialog })));
const AboutDialog = lazy(() => import('./HelpDialogs').then((m) => ({ default: m.AboutDialog })));
import { Sidebar } from './Sidebar';
import {
  Bot, BookOpen, Brain, ChartColumn, Cloud, Columns2, Cpu, DatabaseBackup, FolderPlus, HardDrive, Info, Keyboard, Lock, Palette, PanelLeft, PanelRight, Pencil, Plus, RefreshCw,
  CalendarClock, EyeOff, Settings, SquarePen, SunMoon, Upload, Wrench,
} from 'lucide-react';
import { t } from './i18n';

const LAST_BOT = 'zer0bot.lastBot';

/** Which bot is shown, and which of its conversations (null = its latest). */
interface Selection {
  botId: string | null;
  conversationId: string | null;
}

export function App() {
  const [bots, reloadBots, botsLoaded] = useBots();
  const [models, reloadModels, modelsLoaded] = useModels();
  const [sel, setSel] = useState<Selection>(() => ({ botId: localStorage.getItem(LAST_BOT), conversationId: null }));
  const [sidebarOpen, setSidebarOpen] = useState(true);
  const [editing, setEditing] = useState<'new' | string | null>(null);
  const [settingsOpen, setSettingsOpen] = useState<SettingsTab | null>(null);
  const [paletteOpen, setPaletteOpen] = useState(false);
  const [newProject, setNewProject] = useState(false);
  const [modelPickerSignal, setModelPickerSignal] = useState(0);
  const [prefill, setPrefill] = useState<{ text: string; n: number } | null>(null);
  const [onboarded, setOnboarded] = useState<boolean | null>(null);
  const [prompts, setPrompts] = useState<SavedPrompt[]>([]);
  const [promptsOpen, setPromptsOpen] = useState(false);
  const [compareSignal, setCompareSignal] = useState(0);
  const [canvasSignal, setCanvasSignal] = useState(0);
  const [help, setHelp] = useState<'shortcuts' | 'about' | null>(null);
  const reloadPrompts = () => void api.invoke('prompts:list').then(setPrompts);

  useEffect(() => {
    void api.invoke('settings:get', { key: 'onboarded' }).then((v) => setOnboarded(v === true));
    reloadPrompts();
  }, []);

  const bot = bots.find((b) => b.id === sel.botId) ?? bots[0] ?? null;

  // When no specific conversation is requested, open the bot's latest one.
  useEffect(() => {
    if (!bot) return;
    localStorage.setItem(LAST_BOT, bot.id);
    if (sel.conversationId) return;
    void api.invoke('bots:open', { id: bot.id }).then((r) => setSel({ botId: bot.id, conversationId: r.conversationId }));
  }, [bot, sel.conversationId]);

  const selectBot = (botId: string) => setSel((s) => (s.botId === botId && s.conversationId ? s : { botId, conversationId: null }));

  const newChat = async () => {
    if (!bot) return;
    const r = await api.invoke('bots:open', { id: bot.id, fresh: true });
    setSel({ botId: bot.id, conversationId: r.conversationId });
    reloadBots();
  };

  const openChat = (botId: string, conversationId: string) => setSel({ botId, conversationId });
  /** Not saved, listed, synced or remembered; deleted when zer0bot restarts or quits. */
  const newPrivateChat = async () => {
    if (!bot) return;
    const r = await api.invoke('bots:open', { id: bot.id, private: true });
    setSel({ botId: bot.id, conversationId: r.conversationId });
  };
  /** A fresh chat with the current bot, filed under a project. */
  const newChatIn = async (projectId: string) => {
    if (!bot) return;
    const r = await api.invoke('bots:open', { id: bot.id, fresh: true });
    await api.invoke('conversations:setProject', { conversationId: r.conversationId, projectId });
    setSel({ botId: bot.id, conversationId: r.conversationId });
  };
  /** Opens a project's latest chat, or starts one. */
  const openProject = async (p: ProjectSummary) => {
    const [latest] = await api.invoke('projects:conversations', { projectId: p.id });
    if (latest) openChat(latest.botId, latest.id);
    else await newChatIn(p.id);
  };
  const settingsTab = (tab: SettingsTab) => () => setSettingsOpen(tab);
  const commands: PaletteCommand[] = [
    { id: 'new-chat', label: 'New chat', shortcut: 'Ctrl+N', Icon: SquarePen, run: () => void newChat() },
    { id: 'new-private', label: 'New private chat', keywords: 'incognito temporary secret', Icon: EyeOff, run: () => void newPrivateChat() },
    { id: 'new-bot', label: 'New bot', keywords: 'create persona assistant', Icon: Bot, run: () => setEditing('new') },
    { id: 'new-project', label: 'New project', keywords: 'folder group', Icon: FolderPlus, run: () => setNewProject(true) },
    { id: 'model', label: 'Choose model', keywords: 'switch model picker', shortcut: 'Ctrl+/', Icon: Cpu, run: () => setModelPickerSignal((n) => n + 1) },
    { id: 'compare', label: 'Compare models', shortcut: 'Ctrl+Shift+C', Icon: Columns2, run: () => setCompareSignal((n) => n + 1) },
    { id: 'canvas', label: 'Toggle Canvas', shortcut: 'Ctrl+.', Icon: PanelRight, run: () => setCanvasSignal((n) => n + 1) },
    { id: 'prompts', label: 'Prompt library', keywords: 'saved prompts templates', Icon: BookOpen, run: () => setPromptsOpen(true) },
    { id: 'sidebar', label: 'Toggle sidebar', shortcut: 'Ctrl+B', Icon: PanelLeft, run: () => setSidebarOpen((o) => !o) },
    ...(bot ? [{ id: 'edit-bot', label: `Edit ${bot.name}`, keywords: 'bot settings instructions sandbox', Icon: Pencil, run: () => setEditing(bot.id) }] : []),
    { id: 'settings', label: 'Settings', keywords: 'preferences options', shortcut: 'Ctrl+,', Icon: Settings, run: settingsTab('general') },
    { id: 'providers', label: 'Settings: Providers', keywords: 'api keys connect openai anthropic', Icon: Cloud, run: settingsTab('providers') },
    { id: 'local', label: 'Settings: Local models', keywords: 'download offline gguf ollama', Icon: HardDrive, run: settingsTab('local') },
    { id: 'appearance', label: 'Settings: Appearance', keywords: 'theme colours font size', Icon: Palette, run: settingsTab('appearance') },
    { id: 'tools', label: 'Settings: Tools', keywords: 'search mcp folders approvals', Icon: Wrench, run: settingsTab('tools') },
    { id: 'tasks', label: 'Scheduled tasks', keywords: 'schedule cron daily recurring automation', Icon: CalendarClock, run: settingsTab('tasks') },
    { id: 'memory', label: 'Settings: Memory', Icon: Brain, run: settingsTab('memory') },
    { id: 'usage', label: 'Settings: Usage', keywords: 'cost tokens budget spend', Icon: ChartColumn, run: settingsTab('usage') },
    { id: 'data', label: 'Settings: Data & backup', keywords: 'export import restore', Icon: DatabaseBackup, run: settingsTab('data') },
    { id: 'theme', label: 'Toggle light / dark', keywords: 'theme mode', Icon: SunMoon, run: () => void api.invoke('settings:set', { key: 'theme', value: matchMedia('(prefers-color-scheme: dark)').matches ? 'light' : 'dark' }) },
    { id: 'lock', label: 'Lock zer0bot', keywords: 'password', shortcut: 'Ctrl+Shift+L', Icon: Lock, run: () => void api.invoke('lock:lockNow') },
    { id: 'shortcuts', label: 'Keyboard shortcuts', keywords: 'help keys', shortcut: 'F1', Icon: Keyboard, run: () => setHelp('shortcuts') },
    { id: 'about', label: 'About zer0bot', keywords: 'version diagnostics', Icon: Info, run: () => setHelp('about') },
  ];

  useEvent('menu:command', ({ command }) => {
    if (command === 'newChat') void newChat();
    else if (command === 'newBot') setEditing('new');
    else if (command === 'toggleSidebar') setSidebarOpen((o) => !o);
    else if (command === 'settings') setSettingsOpen('general');
    else if (command === 'modelPicker') setModelPickerSignal((n) => n + 1);
    else if (command === 'compare') setCompareSignal((n) => n + 1);
    else if (command === 'canvas') setCanvasSignal((n) => n + 1);
    else if (command === 'prompts') setPromptsOpen(true);
    else if (command === 'appearance') setSettingsOpen('appearance');
    else if (command === 'shortcuts' || command === 'about') setHelp(command);
    else if (command === 'search') setPaletteOpen(true);
  });

  // Tray "Recent chats", notifications, deep links and Quick Ask → "Open in full window".
  useEvent('navigate', ({ botId, conversationId, prompt }) => {
    setSel((s) => ({ botId: botId ?? s.botId, conversationId: conversationId ?? null }));
    if (prompt) setPrefill((p) => ({ text: prompt, n: (p?.n ?? 0) + 1 }));
    reloadBots();
  });

  if (!bot && !botsLoaded) return <ShellSkeleton />;

  const editingBot = editing && editing !== 'new' ? (bots.find((b) => b.id === editing) ?? null) : null;
  const conversationId = bot && sel.botId === bot.id ? sel.conversationId : null;

  return (
    <div className="flex h-full">
      {!bot && <FirstBot onCreate={() => setEditing('new')} onImported={(id) => { reloadBots(); selectBot(id); }} />}
      {bot && sidebarOpen && (
        <Sidebar
          bots={bots}
          selectedId={bot.id}
          onSelect={selectBot}
          onNewBot={() => setEditing('new')}
          onSettings={() => setSettingsOpen('general')}
          onSearch={() => setPaletteOpen(true)}
          conversationId={conversationId}
          models={models}
          onOpenChat={openChat}
          onNewChat={() => void newChat()}
          onNewChatIn={(id) => void newChatIn(id)}
          onCurrentDeleted={() => setSel({ botId: bot.id, conversationId: null })}
        />
      )}
      {bot && (
      <ChatPane
        key={bot.id}
        bot={bot}
        conversationId={conversationId}
        models={models}
        modelsLoaded={modelsLoaded}
        sidebarOpen={sidebarOpen}
        modelPickerSignal={modelPickerSignal}
        prefill={prefill}
        bots={bots}
        prompts={prompts}
        compareSignal={compareSignal}
        canvasSignal={canvasSignal}
        onSelectBot={selectBot}
        onToggleSidebar={() => setSidebarOpen(true)}
        onEditBot={() => setEditing(bot.id)}
        onNewChat={() => void newChat()}
        onOpenSettings={() => setSettingsOpen('providers')}
      />
      )}
      <UpdateBanner />
      {paletteOpen && (
        <CommandPalette
          commands={commands}
          bots={bots}
          onClose={() => setPaletteOpen(false)}
          onSelectBot={selectBot}
          onOpenChat={openChat}
          onOpenProject={(p) => void openProject(p)}
        />
      )}
      {newProject && <ProjectDialog project={null} models={models} onClose={() => setNewProject(false)} />}
      <Suspense fallback={null}>
      {help === 'shortcuts' && <ShortcutsDialog onClose={() => setHelp(null)} />}
      {help === 'about' && <AboutDialog onClose={() => setHelp(null)} />}
      {editing && (
        <BotEditor
          bot={editingBot}
          models={models}
          onClose={() => setEditing(null)}
          onSaved={(id) => {
            setEditing(null);
            reloadBots();
            if (id) selectBot(id);
          }}
        />
      )}
      {promptsOpen && (
        <PromptLibrary
          prompts={prompts}
          onChanged={reloadPrompts}
          onClose={() => setPromptsOpen(false)}
          onUse={(text) => {
            setPromptsOpen(false);
            setPrefill((p) => ({ text, n: (p?.n ?? 0) + 1 }));
          }}
        />
      )}
      {onboarded === false && (
        <Onboarding
          onDone={() => {
            setOnboarded(true);
            reloadModels();
            reloadBots();
          }}
        />
      )}
      {settingsOpen && (
        <SettingsDialog
          models={models}
          initialTab={settingsOpen}
          bot={bot}
          onClose={() => setSettingsOpen(null)}
          onChanged={() => {
            reloadModels();
            reloadBots();
          }}
        />
      )}
      </Suspense>
    </div>
  );
}

/** First paint while bots load: the real layout, in skeleton form. */
function ShellSkeleton() {
  return (
    <div className="flex h-full" role="status" aria-label="Loading zer0bot" aria-busy="true">
      <div className="flex shrink-0 flex-col gap-4 border-r border-border bg-bg p-3" style={{ width: 'var(--z-sidebar-w, 288px)' }}>
        <Skeleton className="drag mt-1 h-5 w-24" />
        <div className="grid grid-cols-3 gap-2">
          {[0, 1, 2].map((i) => (
            <div key={i} className="flex flex-col items-center gap-2 py-2">
              <Skeleton round className="h-14 w-14" />
              <Skeleton className="h-3 w-12" />
            </div>
          ))}
        </div>
        {[0, 1, 2].map((i) => (
          <div key={i} className="flex items-center gap-3 px-2">
            <Skeleton round className="h-9 w-9 shrink-0" />
            <div className="flex flex-1 flex-col gap-1.5">
              <Skeleton className="h-3 w-20" />
              <Skeleton className="h-2.5 w-full" />
            </div>
          </div>
        ))}
      </div>
      <div className="drag flex flex-1 flex-col items-center justify-end gap-4 bg-surface p-6">
        <Skeleton className="h-28 w-full max-w-3xl rounded-[26px]" />
      </div>
    </div>
  );
}

/** "Restart to update" once a background update has downloaded. */
function UpdateBanner() {
  const [version, setVersion] = useState<string | null>(null);
  useEffect(() => {
    void api.invoke('update:pending').then(setVersion);
  }, []);
  useEvent('update:ready', (p) => setVersion(p.version));
  if (!version) return null;
  return (
    <div role="status" className="z-pop-in fixed bottom-4 right-4 z-40 flex items-center gap-3 rounded-2xl border border-border bg-surface-2 px-4 py-2.5 text-sm shadow-xl">
      <RefreshCw size={14} className="text-accent" aria-hidden="true" />
      {t('update.ready', { version })}
      <button type="button" onClick={() => void api.invoke('update:install')} className="z-press rounded-full bg-fg px-3 py-1 text-xs font-semibold text-bg">
        {t('update.restart')}
      </button>
      <button type="button" onClick={() => setVersion(null)} className="text-xs text-muted hover:text-fg">
        {t('update.later')}
      </button>
    </div>
  );
}

/** No bots yet (fresh install, or the last one was deleted). */
function FirstBot({ onCreate, onImported }: { onCreate: () => void; onImported: (id: string) => void }) {
  const [error, setError] = useState<string | null>(null);
  return (
    <main className="drag flex flex-1 flex-col items-center justify-center gap-6 bg-surface px-6 text-center">
      <Ring size={80} variant="draw" />
      <div className="z-fade-up flex max-w-md flex-col gap-2">
        <h1 className="text-[1.75rem] font-semibold tracking-tight">{t('firstBot.title')}</h1>
        <p className="text-sm text-muted">{t('firstBot.body')}</p>
      </div>
      <div className="no-drag flex flex-wrap items-center justify-center gap-2">
        <button type="button" onClick={onCreate} className="z-press flex items-center gap-2 rounded-full bg-accent px-5 py-2.5 text-sm font-semibold text-on-accent">
          <Plus size={16} aria-hidden="true" /> {t('firstBot.create')}
        </button>
        <button
          type="button"
          onClick={() =>
            void api.invoke('bots:import').then(
              (r) => r && onImported(r.id),
              (err: unknown) => setError(err instanceof Error ? err.message.replace(/^Error invoking remote method '[^']+': (Error: )?/, '') : String(err)),
            )
          }
          className="flex items-center gap-2 rounded-full px-4 py-2.5 text-sm text-muted hover:bg-surface-2 hover:text-fg"
        >
          <Upload size={15} aria-hidden="true" /> {t('firstBot.import')}
        </button>
      </div>
      {error && <p role="alert" className="text-sm text-red-400">{error}</p>}
    </main>
  );
}
