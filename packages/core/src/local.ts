/** Built-in local engine (node-llama-cpp) and model manager types. */

export interface Hardware {
  /** GPU backend in use: 'cuda' | 'vulkan' | 'metal', or false for CPU only. */
  gpu: string | false;
  gpuNames: string[];
  /** Dedicated video memory (shared/unified system memory excluded). */
  vramTotal: number;
  vramFree: number;
  /** Shared system memory the GPU can also use (slower; not counted for fit). */
  vramShared: number;
  ramTotal: number;
  ramFree: number;
  cpuCores: number;
}

export type Fit = 'gpu' | 'cpu' | 'tight' | 'too-big';

export interface CatalogEntry {
  id: string;
  name: string;
  family: string;
  params: string;
  description: string;
  repo: string;
  file: string;
  /** Approximate download size in bytes (exact size comes from Hugging Face at download time). */
  size: number;
  contextWindow: number;
  /** Release month ("YYYY-MM"): the model knows nothing newer. */
  knowledge?: string;
  tags: string[];
  recommended?: boolean;
  /** 'embedding' models power knowledge search instead of chatting. */
  kind?: 'chat' | 'embedding';
}

export interface InstalledModel {
  id: string;
  name: string;
  path: string;
  size: number;
  sha256: string | null;
  source: 'catalog' | 'huggingface' | 'import';
  catalogId?: string;
  addedAt: number;
}

export interface DownloadState {
  id: string;
  name: string;
  received: number;
  total: number;
  /** Bytes per second, smoothed. */
  speed: number;
  status: 'queued' | 'downloading' | 'paused' | 'verifying' | 'done' | 'error' | 'cancelled';
  error?: string;
}

export interface LocalStatus {
  loaded: string | null;
  loading: string | null;
  loadError: string | null;
  downloads: DownloadState[];
}

/** Rough memory a GGUF needs once loaded: weights + KV cache/scratch for a modest context. */
export const memoryNeeded = (fileSize: number) => Math.round(fileSize * 1.15 + 600 * 1024 ** 2);

export function fitFor(fileSize: number, hw: Hardware): Fit {
  const need = memoryNeeded(fileSize);
  if (hw.gpu && hw.vramTotal >= need) return 'gpu';
  if (hw.ramFree >= need) return 'cpu';
  if (hw.ramTotal >= need) return 'tight';
  return 'too-big';
}
