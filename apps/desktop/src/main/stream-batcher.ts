import type { UnifiedChunk } from '@zer0bot/core';

/**
 * Collects chunks and flushes them every `intervalMs` so the renderer gets ~60 updates/s
 * instead of one IPC message per token. Adjacent text/reasoning deltas are merged.
 */
export class StreamBatcher {
  private pending: UnifiedChunk[] = [];
  private timer: ReturnType<typeof setTimeout> | null = null;

  constructor(
    private readonly send: (chunks: UnifiedChunk[], done: boolean) => void,
    private readonly intervalMs = 16,
  ) {}

  push(chunk: UnifiedChunk): void {
    const last = this.pending[this.pending.length - 1];
    if (last && (chunk.type === 'text' || chunk.type === 'reasoning') && last.type === chunk.type) {
      last.delta += chunk.delta;
    } else {
      this.pending.push({ ...chunk });
    }
    this.timer ??= setTimeout(() => this.flush(false), this.intervalMs);
  }

  flush(done: boolean): void {
    if (this.timer) clearTimeout(this.timer);
    this.timer = null;
    if (!this.pending.length && !done) return;
    const chunks = this.pending;
    this.pending = [];
    this.send(chunks, done);
  }
}
