import { describe, expect, it } from 'vitest';
import { isOutOfMemory } from './engine';

describe('isOutOfMemory', () => {
  it('recognises GPU and RAM exhaustion from each backend, and nothing else', () => {
    for (const m of ['vk::Device::allocateMemory: ErrorOutOfDeviceMemory', 'ErrorOutOfHostMemory', 'CUDA error: out of memory', 'ggml_backend_cuda_buffer_type_alloc_buffer: cudaMalloc failed', 'failed to allocate buffer', 'Metal: out of GPU memory']) {
      expect(isOutOfMemory(new Error(m)), m).toBe(true);
    }
    for (const m of ['Model not installed', 'The operation was aborted', 'Invalid GGUF file']) expect(isOutOfMemory(new Error(m)), m).toBe(false);
  });
});
