import { useEffect, useState } from 'react';
import type { SavedPrompt } from '@zer0bot/core';
import { api, useBots, useEvent, useModels } from './api';
import { BotEditor } from './BotEditor';
import { ChatPane } from './ChatPane';
import { Onboarding } from './Onboarding';
import { PromptLibrary } from './PromptLibrary';
import { Ring } from './Ring';
import { SettingsDialog, type SettingsTab } from './SettingsDialog';
import { Sidebar } from './Sidebar';

const LAST_BOT = 'zer0bot.lastBot';

/** Which bot is shown, and which of its conversations (null = its latest). */
interface Selection {
  botId: string | null;
  conversationId: string | null;
}

export function App() {
  const [bots, reloadBots] = useBots();
  const [models, reloadModels] = useModels();
  const [sel, setSel] = useState<Selection>(() => ({ botId: localStorage.getItem(LAST_BOT), conversationId: null }));
  const [sidebarOpen, setSidebarOpen] = useState(true);
  const [editing, setEditing] = useState<'new' | string | null>(null);
  const [settingsOpen, setSettingsOpen] = useState<SettingsTab | null>(null);
  const [searchSignal, setSearchSignal] = useState(0);
  const [modelPickerSignal, setModelPickerSignal] = useState(0);
  const [prefill, setPrefill] = useState<{ text: string; n: number } | null>(null);
  const [onboarded, setOnboarded] = useState<boolean | null>(null);
  const [prompts, setPrompts] = useState<SavedPrompt[]>([]);
  const [promptsOpen, setPromptsOpen] = useState(false);
  const [compareSignal, setCompareSignal] = useState(0);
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

  useEvent('menu:command', ({ command }) => {
    if (command === 'newChat') void newChat();
    else if (command === 'newBot') setEditing('new');
    else if (command === 'toggleSidebar') setSidebarOpen((o) => !o);
    else if (command === 'settings') setSettingsOpen('general');
    else if (command === 'modelPicker') setModelPickerSignal((n) => n + 1);
    else if (command === 'compare') setCompareSignal((n) => n + 1);
    else if (command === 'prompts') setPromptsOpen(true);
    else if (command === 'search') {
      setSidebarOpen(true);
      setSearchSignal((n) => n + 1);
    }
  });

  // Tray "Recent chats", notifications, deep links and Quick Ask → "Open in full window".
  useEvent('navigate', ({ botId, conversationId, prompt }) => {
    setSel((s) => ({ botId: botId ?? s.botId, conversationId: conversationId ?? null }));
    if (prompt) setPrefill((p) => ({ text: prompt, n: (p?.n ?? 0) + 1 }));
    reloadBots();
  });

  if (!bot) {
    return (
      <div className="drag flex h-full items-center justify-center">
        <Ring size={48} pulse />
      </div>
    );
  }

  const editingBot = editing && editing !== 'new' ? (bots.find((b) => b.id === editing) ?? null) : null;
  const conversationId = sel.botId === bot.id ? sel.conversationId : null;

  return (
    <div className="flex h-full">
      {sidebarOpen && (
        <Sidebar
          bots={bots}
          selectedId={bot.id}
          onSelect={selectBot}
          onNewBot={() => setEditing('new')}
          onSettings={() => setSettingsOpen('general')}
          searchSignal={searchSignal}
        />
      )}
      <ChatPane
        key={bot.id}
        bot={bot}
        conversationId={conversationId}
        models={models}
        sidebarOpen={sidebarOpen}
        modelPickerSignal={modelPickerSignal}
        prefill={prefill}
        bots={bots}
        prompts={prompts}
        compareSignal={compareSignal}
        onSelectBot={selectBot}
        onToggleSidebar={() => setSidebarOpen(true)}
        onOpenConversation={(id) => setSel({ botId: bot.id, conversationId: id })}
        onCurrentDeleted={() => setSel({ botId: bot.id, conversationId: null })}
        onEditBot={() => setEditing(bot.id)}
        onNewChat={() => void newChat()}
        onOpenSettings={() => setSettingsOpen('providers')}
      />
      {editing && (
        <BotEditor
          bot={editingBot}
          models={models}
          canDelete={bots.length > 1}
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
          onClose={() => setSettingsOpen(null)}
          onChanged={() => {
            reloadModels();
            reloadBots();
          }}
        />
      )}
    </div>
  );
}
