import { describe, expect, it, vi } from 'vitest';
import type { UnifiedChunk } from '@zer0bot/core';
import { StreamBatcher } from './stream-batcher';

describe('StreamBatcher', () => {
  it('merges adjacent deltas and flushes on a timer', () => {
    vi.useFakeTimers();
    const sent: [UnifiedChunk[], boolean][] = [];
    const b = new StreamBatcher((c, d) => sent.push([c, d]));
    b.push({ type: 'text', delta: 'a' });
    b.push({ type: 'text', delta: 'b' });
    b.push({ type: 'reasoning', delta: 'r' });
    b.push({ type: 'text', delta: 'c' });
    expect(sent).toHaveLength(0);
    vi.advanceTimersByTime(16);
    expect(sent).toEqual([[[{ type: 'text', delta: 'ab' }, { type: 'reasoning', delta: 'r' }, { type: 'text', delta: 'c' }], false]]);
    b.push({ type: 'finish', reason: 'stop' });
    b.flush(true);
    expect(sent[1]).toEqual([[{ type: 'finish', reason: 'stop' }], true]);
    vi.useRealTimers();
  });
});
