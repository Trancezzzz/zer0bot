import type { WebContents } from 'electron';
import type { UnifiedChatRequest, UnifiedChunk } from '@zer0bot/core';
import { streamWithFallback, type Attempt } from '@zer0bot/providers';
import type { ProviderService } from './providers-service';
import { StreamBatcher } from './stream-batcher';

const active = new Map<string, AbortController>();
const byConversation = new Map<string, AbortController[]>();

/** Stops by stream id or by conversation id. */
export function stopStream(id: string): void {
  active.get(id)?.abort();
  for (const c of byConversation.get(id) ?? []) c.abort();
}

export interface StreamTarget {
  providerId: string;
  request: UnifiedChatRequest;
}

/**
 * Runs a chat stream in the main process and forwards batched chunks to `sender`.
 * `onChunk` sees every chunk (used for persistence). Resolves when the stream ends.
 */
export async function runStream(
  providers: ProviderService,
  streamId: string,
  targets: StreamTarget[],
  sender: WebContents | null,
  opts: { onChunk?: (c: UnifiedChunk) => void; conversationId?: string; messageId?: string } = {},
): Promise<void> {
  const { onChunk, conversationId, messageId } = opts;
  const ctrl = new AbortController();
  active.set(streamId, ctrl);
  // Stop-by-conversation aborts every reply in it (Compare runs several).
  if (conversationId) byConversation.set(conversationId, [...(byConversation.get(conversationId) ?? []), ctrl]);
  const batcher = new StreamBatcher((chunks, done) => {
    if (sender && !sender.isDestroyed()) sender.send('chat:chunks', { streamId, conversationId, messageId, chunks, done });
  });
  try {
    const attempts: Attempt[] = targets.map((t) => {
      const { provider, creds } = providers.get(t.providerId);
      return { provider, creds, req: t.request };
    });
    for await (const chunk of streamWithFallback(attempts, ctrl.signal)) {
      onChunk?.(chunk);
      batcher.push(chunk);
    }
  } catch (err) {
    const chunk: UnifiedChunk = { type: 'error', message: err instanceof Error ? err.message : String(err) };
    onChunk?.(chunk);
    batcher.push(chunk);
    batcher.push({ type: 'finish', reason: 'error' });
  } finally {
    active.delete(streamId);
    if (conversationId) {
      const rest = (byConversation.get(conversationId) ?? []).filter((c) => c !== ctrl);
      if (rest.length) byConversation.set(conversationId, rest);
      else byConversation.delete(conversationId);
    }
    batcher.flush(true);
  }
}

/** Lets longer operations (agent turns) be cancelled by the same Stop button. Returns an unregister function. */
export function registerAbort(conversationId: string, ctrl: AbortController): () => void {
  byConversation.set(conversationId, [...(byConversation.get(conversationId) ?? []), ctrl]);
  return () => {
    const rest = (byConversation.get(conversationId) ?? []).filter((c) => c !== ctrl);
    if (rest.length) byConversation.set(conversationId, rest);
    else byConversation.delete(conversationId);
  };
}
