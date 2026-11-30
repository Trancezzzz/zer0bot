import type { ChatProvider, Credentials, UnifiedChatRequest, UnifiedChunk } from '@zer0bot/core';

export interface Attempt {
  provider: ChatProvider;
  creds: Credentials;
  req: UnifiedChatRequest;
}

/**
 * Streams from the first attempt; if it fails before producing any output, moves on to the
 * next and emits a notice. Errors after output has started are passed through unchanged.
 */
export async function* streamWithFallback(attempts: Attempt[], signal: AbortSignal): AsyncGenerator<UnifiedChunk> {
  for (let i = 0; i < attempts.length; i++) {
    const { provider, creds, req } = attempts[i]!;
    const buffered: UnifiedChunk[] = [];
    let started = false;
    let failed: string | null = null;
    for await (const chunk of provider.streamChat(req, creds, signal)) {
      if (!started && chunk.type === 'error') failed = chunk.message;
      if (failed && !started) {
        buffered.push(chunk);
        continue;
      }
      if (chunk.type === 'text' || chunk.type === 'reasoning' || chunk.type === 'tool_call') started = true;
      yield chunk;
    }
    const next = attempts[i + 1];
    if (!failed || started || !next || signal.aborted) {
      yield* buffered;
      return;
    }
    yield { type: 'notice', message: `${provider.displayName} ${req.model} failed (${failed}); falling back to ${next.provider.displayName} ${next.req.model}` };
  }
}
