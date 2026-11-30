/**
 * Reciprocal-rank fusion: combines ranked lists (keyword + vector) without needing their scores
 * to be comparable. An item ranked high in either list rises to the top.
 */
export function reciprocalRankFusion<T extends string | number>(lists: T[][], k = 60): { id: T; score: number }[] {
  const scores = new Map<T, number>();
  for (const list of lists) list.forEach((id, rank) => scores.set(id, (scores.get(id) ?? 0) + 1 / (k + rank + 1)));
  return [...scores].map(([id, score]) => ({ id, score })).sort((a, b) => b.score - a.score);
}

/** Turns free text into a safe FTS5 query: quoted terms OR-ed together (no FTS syntax injection). */
export function ftsQuery(text: string): string | null {
  const terms = [...new Set(text.toLowerCase().match(/[\p{L}\p{N}]{2,}/gu) ?? [])].slice(0, 32);
  return terms.length ? terms.map((t) => `"${t}"`).join(' OR ') : null;
}
