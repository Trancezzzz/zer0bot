import { describe, expect, it } from 'vitest';
import { CATALOG, hfFileInfo } from './catalog';

describe('model catalog', () => {
  it('has unique ids, GGUF files and one recommended chat model', () => {
    expect(new Set(CATALOG.map((c) => c.id)).size).toBe(CATALOG.length);
    for (const c of CATALOG) {
      expect(c.repo).toMatch(/^[\w.-]+\/[\w.-]+$/);
      expect(c.file).toMatch(/\.gguf$/);
      expect(c.size).toBeGreaterThan(0);
    }
    expect(CATALOG.filter((c) => c.recommended && c.kind !== 'embedding').map((c) => c.id)).toEqual(['qwen3.5-4b']);
    expect(CATALOG.filter((c) => c.tags.includes('uncensored')).every((c) => /Uncensored/.test(c.name))).toBe(true);
  });

  // Opt-in (network): ZER0BOT_HF_TEST=1 checks every file exists and its size is close to the listed one.
  it.runIf(process.env['ZER0BOT_HF_TEST'])('every file exists on Hugging Face', async () => {
    for (const c of CATALOG) {
      const { size } = await hfFileInfo(c.repo, c.file);
      expect(Math.abs(size - c.size) / size, c.id).toBeLessThan(0.1);
    }
  }, 120_000);
});
