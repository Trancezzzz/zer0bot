import { describe, expect, it } from 'vitest';
import { chunkText } from './chunk';
import { ftsQuery, reciprocalRankFusion } from './fuse';

describe('chunkText', () => {
  it('keeps page and heading locations and never mixes pages', () => {
    const text = '[Page 1]\nIntro paragraph about apples and their cultivation history.\n\n[Page 2]\nSecond page talks about pears in some detail here.';
    expect(chunkText(text)).toEqual([
      { text: 'Intro paragraph about apples and their cultivation history.', location: 'page 1' },
      { text: 'Second page talks about pears in some detail here.', location: 'page 2' },
    ]);
    const md = '# Setup\nInstall the thing carefully first.\n\n# Usage\nRun the thing with care and attention.';
    expect(chunkText(md).map((c) => c.location)).toEqual(['Setup', 'Usage']);
  });

  it('packs paragraphs up to the size limit with overlap, splitting long ones on sentences', () => {
    const para = (n: number) => `Paragraph ${n} ` + 'word '.repeat(40);
    const chunks = chunkText([1, 2, 3, 4, 5, 6].map(para).join('\n\n'), { size: 500, overlap: 50 });
    expect(chunks.length).toBeGreaterThan(1);
    for (const c of chunks) expect(c.text.length).toBeLessThanOrEqual(560);
    expect(chunks[1]!.text.startsWith('word')).toBe(true); // overlap carried over
    const long = 'This is a sentence that goes on. '.repeat(100);
    expect(chunkText(long, { size: 300 }).every((c) => c.text.length <= 360)).toBe(true);
  });
});

describe('fusion and FTS queries', () => {
  it('ranks items found by both lists first', () => {
    const fused = reciprocalRankFusion([[1, 2, 3], [3, 4, 1]]);
    expect(fused.slice(0, 2).map((x) => x.id).sort()).toEqual([1, 3]);
    expect(fused.map((x) => x.id)).toHaveLength(4);
  });

  it('builds injection-safe FTS queries', () => {
    expect(ftsQuery('What is the "refund" policy? OR NEAR(x)')).toBe('"what" OR "is" OR "the" OR "refund" OR "policy" OR "or" OR "near"');
    expect(ftsQuery('?!')).toBeNull();
  });
});
