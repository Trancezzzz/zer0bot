import { describe, expect, it } from 'vitest';
import { fitFor, type Hardware } from '@zer0bot/core';

const GB = 1024 ** 3;
// An RTX 4050 Laptop: 6 GB dedicated (Vulkan also reports 8 GB shared, which must not count).
const laptop: Hardware = { gpu: 'vulkan', gpuNames: ['RTX 4050'], vramTotal: 5.8 * GB, vramFree: 4.6 * GB, vramShared: 8.3 * GB, ramTotal: 14.7 * GB, ramFree: 6 * GB, cpuCores: 12 };

describe('fitFor', () => {
  it('rates models by dedicated VRAM, then free RAM, then total RAM', () => {
    expect(fitFor(2.0 * GB, laptop)).toBe('gpu'); // 3B Q4
    expect(fitFor(4.7 * GB, laptop)).toBe('cpu'); // 7B Q4 needs ~6 GB: too big for 5.8 GB VRAM
    expect(fitFor(4.7 * GB, { ...laptop, ramFree: 2 * GB })).toBe('tight');
    expect(fitFor(20 * GB, laptop)).toBe('too-big');
    expect(fitFor(0.4 * GB, { ...laptop, gpu: false })).toBe('cpu');
  });
});
