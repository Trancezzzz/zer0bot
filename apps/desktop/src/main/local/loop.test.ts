import { describe, expect, it } from 'vitest';
import { isLooping } from './engine';

describe('isLooping', () => {
  it('catches a line repeated over and over (the "Yui Kondo as Mimi\'s friend" case)', () => {
    const text = 'Voice Actors:\nYui Aragaki as Mimi\n' + 'Yui Kondo as Mimi’s friend\n'.repeat(4);
    expect(isLooping(text)).toBe(true);
    expect(isLooping(text.replace(/(friend\n)$/, ''))).toBe(false); // only 3 complete repeats so far
  });

  it('catches a repeating block of lines', () => {
    expect(isLooping('Intro\n' + '- Step one is here\n- Step two is here\n'.repeat(3))).toBe(true);
  });

  it('leaves normal answers, short repeats and code alone', () => {
    expect(isLooping('Hello there.\nThis is a normal answer.\nWith different lines.\nAnd an end.\n')).toBe(false);
    expect(isLooping('}\n}\n}\n}\n')).toBe(false); // closing braces are short and legit
    expect(isLooping('| a | b |\n|---|---|\n| 1 | 2 |\n| 3 | 4 |\n')).toBe(false);
  });
});
