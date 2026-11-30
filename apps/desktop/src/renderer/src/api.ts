import { useCallback, useEffect, useRef, useState } from 'react';
import type { BotSummary, ConversationSummary, IpcEvent, IpcEvents, ModelGroup, StoredMessage, StoredPart } from '@zer0bot/core';

export const api = window.zer0bot;

export function useEvent<E extends IpcEvent>(event: E, listener: (p: IpcEvents[E]) => void) {
  const ref = useRef(listener);
  useEffect(() => {
    ref.current = listener;
  });
  useEffect(() => api.on(event, (p) => ref.current(p)), [event]);
}

/** Loads data via `load` and reloads whenever `reload()` is called or a matching data event fires. */
function useLoad<T>(load: () => Promise<T>, initial: T, scope?: IpcEvents['data:changed']['scope']) {
  const [data, setData] = useState<T>(initial);
  const [loaded, setLoaded] = useState(false);
  const [version, setVersion] = useState(0);
  const reload = useCallback(() => setVersion((v) => v + 1), []);
  useEffect(() => {
    let live = true;
    void load().then((d) => {
      if (!live) return;
      setData(d);
      setLoaded(true);
    });
    return () => {
      live = false;
    };
    // `load` changes identity every render; `version` alone drives reloads.
  }, [version]);
  useEvent('data:changed', (p) => {
    if (p.scope === scope) reload();
  });
  return [data, reload, loaded] as const;
}

export const useBots = () => useLoad<BotSummary[]>(() => api.invoke('bots:list'), [], 'bots');
export const useModels = () => useLoad<ModelGroup[]>(() => api.invoke('models:all'), [], 'providers');

export interface LiveReply {
  text: string;
  reasoning: string;
  extra: StoredPart[];
}

/** Messages for a conversation plus in-flight replies (keyed by message id), merged from 'chat:chunks'. */
export function useConversation(conversationId: string | null) {
  const [messages, setMessages] = useState<StoredMessage[]>([]);
  const [liveById, setLiveById] = useState<Record<string, LiveReply>>({});
  const [info, setInfo] = useState<ConversationSummary | null>(null);
  const [loadedId, setLoadedId] = useState<string | null>(null);
  const pending = useRef(new Set<string>());

  const reload = useCallback(async () => {
    if (!conversationId) return setMessages([]);
    const [msgs, summary] = await Promise.all([
      api.invoke('conversations:messages', { conversationId }),
      api.invoke('conversations:get', { conversationId }),
    ]);
    setMessages(msgs);
    setInfo(summary);
    setLoadedId(conversationId);
  }, [conversationId]);

  useEffect(() => {
    setLiveById({});
    pending.current.clear();
    void reload();
  }, [reload]);

  useEvent('chat:chunks', ({ conversationId: id, messageId, streamId, chunks, done }) => {
    if (id !== conversationId) return;
    const key = messageId ?? streamId;
    pending.current.add(key);
    setLiveById((all) => {
      const prev = all[key];
      const next: LiveReply = prev ? { ...prev, extra: [...prev.extra] } : { text: '', reasoning: '', extra: [] };
      for (const c of chunks) {
        if (c.type === 'text') next.text += c.delta;
        else if (c.type === 'reasoning') next.reasoning += c.delta;
        else if (c.type === 'notice' || c.type === 'error') next.extra.push({ type: c.type, message: c.message });
      }
      return { ...all, [key]: next };
    });
    if (done) {
      pending.current.delete(key);
      // Keep showing live text until the saved version has been reloaded.
      void reload().then(() =>
        setLiveById((all) => Object.fromEntries(Object.entries(all).filter(([k]) => k !== key))),
      );
    }
  });

  const last = messages.at(-1);
  // The single-chat view shows the reply streaming into the newest message.
  const live = (last && liveById[last.id]) ?? Object.values(liveById)[0] ?? null;
  return { messages, live, liveById, info, reload, loading: !!conversationId && loadedId !== conversationId };
}
