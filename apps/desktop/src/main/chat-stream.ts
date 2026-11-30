import type { WebContents } from 'electron';
import type { UnifiedChatRequest, UnifiedChunk } from '@zer0bot/core';
import { streamWithFallback, type Attempt } from '@zer0bot/providers';
import type { ProviderService } from './providers-service';
import { StreamBatcher } from './stream-batcher';

const active = new Map<string, AbortController>();

export function stopStream(streamId: string): void {
  active.get(streamId)?.abort();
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
  onChunk?: (c: UnifiedChunk) => void,
): Promise<void> {
  const ctrl = new AbortController();
  active.set(streamId, ctrl);
  const batcher = new StreamBatcher((chunks, done) => {
    if (sender && !sender.isDestroyed()) sender.send('chat:chunks', { streamId, chunks, done });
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
    batcher.flush(true);
  }
}
