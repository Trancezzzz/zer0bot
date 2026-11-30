import { useEffect, useState } from 'react';
import { api, useBots, useEvent, useModels } from './api';
import { BotEditor } from './BotEditor';
import { ChatPane } from './ChatPane';
import { Ring } from './Ring';
import { SettingsDialog } from './SettingsDialog';
import { Sidebar } from './Sidebar';

const LAST_BOT = 'zer0bot.lastBot';

export function App() {
  const [bots, reloadBots] = useBots();
  const [models, reloadModels] = useModels();
  const [selectedId, setSelectedId] = useState<string | null>(() => localStorage.getItem(LAST_BOT));
  const [conversationId, setConversationId] = useState<string | null>(null);
  const [sidebarOpen, setSidebarOpen] = useState(true);
  const [editing, setEditing] = useState<'new' | string | null>(null);
  const [settingsOpen, setSettingsOpen] = useState(false);
  const [searchSignal, setSearchSignal] = useState(0);

  const bot = bots.find((b) => b.id === selectedId) ?? bots[0] ?? null;

  // Open the selected bot's latest conversation whenever the bot changes.
  useEffect(() => {
    if (!bot) return;
    localStorage.setItem(LAST_BOT, bot.id);
    void api.invoke('bots:open', { id: bot.id }).then((r) => setConversationId(r.conversationId));
  }, [bot?.id]); // eslint-disable-line react-hooks/exhaustive-deps -- only re-open on bot switch

  const newChat = async () => {
    if (!bot) return;
    const r = await api.invoke('bots:open', { id: bot.id, fresh: true });
    setConversationId(r.conversationId);
    reloadBots();
  };

  useEvent('menu:command', ({ command }) => {
    if (command === 'newChat') void newChat();
    else if (command === 'newBot') setEditing('new');
    else if (command === 'toggleSidebar') setSidebarOpen((o) => !o);
    else if (command === 'settings') setSettingsOpen(true);
    else if (command === 'search') {
      setSidebarOpen(true);
      setSearchSignal((n) => n + 1);
    }
  });

  if (!bot) {
    return (
      <div className="drag flex h-full items-center justify-center">
        <Ring size={48} pulse />
      </div>
    );
  }

  const editingBot = editing && editing !== 'new' ? (bots.find((b) => b.id === editing) ?? null) : null;

  return (
    <div className="flex h-full">
      {sidebarOpen && (
        <Sidebar
          bots={bots}
          selectedId={bot.id}
          onSelect={setSelectedId}
          onNewBot={() => setEditing('new')}
          onSettings={() => setSettingsOpen(true)}
          searchSignal={searchSignal}
        />
      )}
      <ChatPane
        key={bot.id}
        bot={bot}
        conversationId={conversationId}
        models={models}
        sidebarOpen={sidebarOpen}
        onToggleSidebar={() => setSidebarOpen(true)}
        onEditBot={() => setEditing(bot.id)}
        onNewChat={() => void newChat()}
        onOpenSettings={() => setSettingsOpen(true)}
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
            if (id) setSelectedId(id);
          }}
        />
      )}
      {settingsOpen && (
        <SettingsDialog
          models={models}
          onClose={() => setSettingsOpen(false)}
          onChanged={() => {
            reloadModels();
            reloadBots();
          }}
        />
      )}
    </div>
  );
}
