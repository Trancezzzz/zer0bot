import { describe, expect, it } from 'vitest';
import { contrast, luminance, readableAccent } from './colors';

describe('accessible accents', () => {
  it('computes WCAG luminance and contrast', () => {
    expect(luminance('#ffffff')).toBeCloseTo(1);
    expect(luminance('#000000')).toBe(0);
    expect(contrast('#ffffff', '#000000')).toBeCloseTo(21);
  });

  it('adjusts any accent to at least 4.5:1 against the surface, in both modes', () => {
    for (const accent of ['#ffff00', '#33d6ea', '#8a7cf7', '#202020', '#fbbf24', '#e879f9']) {
      expect(contrast(readableAccent(accent, '#ffffff', false), '#ffffff'), `${accent} on light`).toBeGreaterThanOrEqual(4.5);
      expect(contrast(readableAccent(accent, '#1e1e1e', true), '#1e1e1e'), `${accent} on dark`).toBeGreaterThanOrEqual(4.5);
    }
  });

  it('leaves already-readable accents alone', () => {
    expect(readableAccent('#33d6ea', '#1e1e1e', true)).toBe('#33d6ea');
  });
});
