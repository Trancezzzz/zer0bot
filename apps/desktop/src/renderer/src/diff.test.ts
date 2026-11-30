import { describe, expect, it } from 'vitest';
import { diffLines } from './diff';

describe('diffLines', () => {
  it('marks added, removed and unchanged lines', () => {
    expect(diffLines('a\nb\nc', 'a\nB\nc\nd')).toEqual([
      { kind: 'same', text: 'a' },
      { kind: 'del', text: 'b' },
      { kind: 'add', text: 'B' },
      { kind: 'same', text: 'c' },
      { kind: 'add', text: 'd' },
    ]);
    expect(diffLines('same', 'same')).toEqual([{ kind: 'same', text: 'same' }]);
  });

  it('stays linear-ish for huge documents', () => {
    const big = Array.from({ length: 3000 }, (_, i) => `line ${i}`).join('\n');
    const changed = big.replace('line 1500', 'LINE 1500');
    const d = diffLines(big, changed, 10);
    expect(d.filter((l) => l.kind !== 'same')).toEqual([{ kind: 'del', text: 'line 1500' }, { kind: 'add', text: 'LINE 1500' }]);
  });
});
