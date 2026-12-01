import { describe, expect, it } from 'vitest';
import { isLooping, trimLoop } from '../loop';

const looped = 'Voice Actors:\nYui Aragaki as Mimi\n' + 'Yui Kondo as Mimi’s friend\n'.repeat(6) + 'Yui Ko';

describe('loop guard', () => {
  it('catches a line repeated over and over (the "Yui Kondo as Mimi\'s friend" case)', () => {
    expect(isLooping(looped)).toBe(true);
    expect(isLooping('Voice Actors:\n' + 'Yui Kondo as Mimi’s friend\n'.repeat(3))).toBe(false); // only 3 repeats so far
  });

  it('catches a repeating block of lines', () => {
    expect(isLooping('Intro\n' + '- Step one is here\n- Step two is here\n'.repeat(3))).toBe(true);
  });

  it('leaves normal answers, short repeats and code alone', () => {
    expect(isLooping('Hello there.\nThis is a normal answer.\nWith different lines.\nAnd an end.\n')).toBe(false);
    expect(isLooping('}\n}\n}\n}\n')).toBe(false); // closing braces are short and legit
    expect(isLooping('| a | b |\n|---|---|\n| 1 | 2 |\n| 3 | 4 |\n')).toBe(false);
  });

  it('trims the saved reply down to one copy of the repeat', () => {
    expect(trimLoop(looped)).toBe('Voice Actors:\nYui Aragaki as Mimi\nYui Kondo as Mimi’s friend\n');
    expect(trimLoop('Intro\n' + '- a step here\n- b step here\n\n'.repeat(3))).toBe('Intro\n- a step here\n- b step here\n');
    expect(trimLoop('A normal reply.\nNo loop.')).toBe('A normal reply.\nNo loop.');
  });
});
