import type { ContentPart, UnifiedMessage } from '@zer0bot/core';

export const errorMessage = (err: unknown) => (err instanceof Error ? err.message : String(err));

export const isAbort = (err: unknown, signal?: AbortSignal) =>
  signal?.aborted || (err instanceof Error && (err.name === 'AbortError' || err.name === 'APIUserAbortError'));

/** Attached files travel as text in a fenced block for providers without native file input. */
export const fileAsText = (p: Extract<ContentPart, { type: 'file' }>) => `<file name="${p.name}">\n${p.text}\n</file>`;

export const textOf = (m: UnifiedMessage) =>
  m.content
    .map((p) => (p.type === 'text' ? p.text : p.type === 'file' ? fileAsText(p) : ''))
    .filter(Boolean)
    .join('\n\n');
