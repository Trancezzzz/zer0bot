import { HttpResponse } from 'msw';
import type { UnifiedChunk } from '@zer0bot/core';

export const sseResponse = (events: { event?: string; data: unknown }[]) =>
  new HttpResponse(
    events.map((e) => `${e.event ? `event: ${e.event}\n` : ''}data: ${typeof e.data === 'string' ? e.data : JSON.stringify(e.data)}\n\n`).join(''),
    { headers: { 'content-type': 'text/event-stream' } },
  );

export const ndjsonResponse = (rows: unknown[]) =>
  new HttpResponse(rows.map((r) => JSON.stringify(r)).join('\n') + '\n', { headers: { 'content-type': 'application/x-ndjson' } });

export async function collect(it: AsyncIterable<UnifiedChunk>): Promise<UnifiedChunk[]> {
  const out: UnifiedChunk[] = [];
  for await (const c of it) out.push(c);
  return out;
}

export const textFrom = (chunks: UnifiedChunk[]) => chunks.map((c) => (c.type === 'text' ? c.delta : '')).join('');
