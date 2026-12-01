/** Complete, non-empty, trimmed lines (the last line may still be streaming). */
const lines = (text: string) =>
  text
    .slice(0, text.lastIndexOf('\n') + 1)
    .split('\n')
    .map((l) => l.trim())
    .filter(Boolean);

/** The repeating tail: unit size in lines and how many times it repeats, or null. */
function loopAt(all: string[]): { size: number; times: number } | null {
  for (let size = 1; size <= 4; size++) {
    const unit = all.slice(-size);
    if (unit.length < size || unit.join('').length < 12 / (size === 1 ? 1 : 2)) continue;
    let times = 1;
    while (all.length >= size * (times + 1) && all.slice(-size * (times + 1), -size * times).every((l, i) => l === unit[i])) times++;
    if (times >= (size === 1 ? 4 : 3)) return { size, times };
  }
  return null;
}

/** True when a reply ends in the same line 4+ times in a row, or a block of 2-4 lines 3+ times. */
export const isLooping = (text: string): boolean => loopAt(lines(text.slice(-8000))) !== null;

/** Keeps one copy of a looping tail and drops the repeats (and any partial line after them). */
export function trimLoop(text: string): string {
  const all = text.slice(0, text.lastIndexOf('\n') + 1).split('\n');
  const kept = all.filter((l) => l.trim());
  const loop = loopAt(kept.map((l) => l.trim()));
  if (!loop) return text;
  // Walk back over the repeated non-empty lines in the raw text and cut them off.
  let drop = loop.size * (loop.times - 1);
  let end = all.length;
  while (drop > 0 && end > 0) {
    end--;
    if (all[end]!.trim()) drop--;
  }
  return all.slice(0, end).join('\n').trimEnd() + '\n';
}
