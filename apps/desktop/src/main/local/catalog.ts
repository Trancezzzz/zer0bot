import type { CatalogEntry } from '@zer0bot/core';

const GB = 1024 ** 3;

/** Recommended GGUF models (Q4_K_M quantisations, verified on Hugging Face). Exact size/sha256 are fetched at download time. */
export const CATALOG: CatalogEntry[] = [
  {
    id: 'qwen2.5-0.5b', name: 'Qwen 2.5 0.5B Instruct', family: 'Qwen', params: '0.5B', size: 0.4 * GB, contextWindow: 32_768,
    description: 'Tiny and very fast. Good for quick questions, summaries and trying things out.',
    repo: 'bartowski/Qwen2.5-0.5B-Instruct-GGUF', file: 'Qwen2.5-0.5B-Instruct-Q4_K_M.gguf', tags: ['fast'],
  },
  {
    id: 'llama-3.2-1b', name: 'Llama 3.2 1B Instruct', family: 'Llama', params: '1B', size: 0.81 * GB, contextWindow: 131_072,
    description: 'Small, quick and multilingual. Runs comfortably on almost any laptop.',
    repo: 'bartowski/Llama-3.2-1B-Instruct-GGUF', file: 'Llama-3.2-1B-Instruct-Q4_K_M.gguf', tags: ['fast'],
  },
  {
    id: 'gemma-2-2b', name: 'Gemma 2 2B Instruct', family: 'Gemma', params: '2B', size: 1.71 * GB, contextWindow: 8192,
    description: 'Well-rounded small model with clear, friendly writing.',
    repo: 'bartowski/gemma-2-2b-it-GGUF', file: 'gemma-2-2b-it-Q4_K_M.gguf', tags: ['writing'],
  },
  {
    id: 'llama-3.2-3b', name: 'Llama 3.2 3B Instruct', family: 'Llama', params: '3B', size: 2.02 * GB, contextWindow: 131_072,
    description: 'The best everyday pick for most laptops: capable, fast, long context.',
    repo: 'bartowski/Llama-3.2-3B-Instruct-GGUF', file: 'Llama-3.2-3B-Instruct-Q4_K_M.gguf', tags: ['general'], recommended: true,
  },
  {
    id: 'phi-3.5-mini', name: 'Phi 3.5 Mini Instruct', family: 'Phi', params: '3.8B', size: 2.39 * GB, contextWindow: 131_072,
    description: 'Strong reasoning and maths for its size.',
    repo: 'bartowski/Phi-3.5-mini-instruct-GGUF', file: 'Phi-3.5-mini-instruct-Q4_K_M.gguf', tags: ['reasoning'],
  },
  {
    id: 'qwen2.5-7b', name: 'Qwen 2.5 7B Instruct', family: 'Qwen', params: '7B', size: 4.68 * GB, contextWindow: 32_768,
    description: 'Noticeably smarter all-rounder. Wants a GPU with 6 GB+ or 16 GB of RAM.',
    repo: 'bartowski/Qwen2.5-7B-Instruct-GGUF', file: 'Qwen2.5-7B-Instruct-Q4_K_M.gguf', tags: ['general'],
  },
  {
    id: 'qwen2.5-coder-7b', name: 'Qwen 2.5 Coder 7B Instruct', family: 'Qwen', params: '7B', size: 4.68 * GB, contextWindow: 32_768,
    description: 'Tuned for writing, explaining and fixing code.',
    repo: 'bartowski/Qwen2.5-Coder-7B-Instruct-GGUF', file: 'Qwen2.5-Coder-7B-Instruct-Q4_K_M.gguf', tags: ['code'],
  },
  {
    id: 'llama-3.1-8b', name: 'Llama 3.1 8B Instruct', family: 'Llama', params: '8B', size: 4.92 * GB, contextWindow: 131_072,
    description: 'Popular, capable general model with a long context window.',
    repo: 'bartowski/Meta-Llama-3.1-8B-Instruct-GGUF', file: 'Meta-Llama-3.1-8B-Instruct-Q4_K_M.gguf', tags: ['general'],
  },
  {
    id: 'nomic-embed-text-v1.5', name: 'Nomic Embed Text v1.5', family: 'Nomic', params: '137M', size: 0.08 * GB, contextWindow: 8192,
    description: 'Small, fast embedding model for searching your files privately. Needed for meaning-based knowledge search.',
    repo: 'nomic-ai/nomic-embed-text-v1.5-GGUF', file: 'nomic-embed-text-v1.5.Q4_K_M.gguf', tags: ['knowledge'], kind: 'embedding',
  },
];

export const hfDownloadUrl = (repo: string, file: string) => `https://huggingface.co/${repo}/resolve/main/${file.split('/').map(encodeURIComponent).join('/')}`;

/** Exact size and SHA-256 for a file in a Hugging Face repo (from its public tree API). */
export async function hfFileInfo(repo: string, file: string, fetchImpl: typeof fetch = fetch): Promise<{ size: number; sha256: string | null }> {
  const dir = file.includes('/') ? `/${file.split('/').slice(0, -1).join('/')}` : '';
  const res = await fetchImpl(`https://huggingface.co/api/models/${repo}/tree/main${dir}`, { signal: AbortSignal.timeout(20_000) });
  if (res.status === 401 || res.status === 404) throw new Error(`Hugging Face repo not found or private: ${repo}`);
  if (!res.ok) throw new Error(`Hugging Face lookup failed: HTTP ${res.status}`);
  const entries = (await res.json()) as { path: string; size: number; lfs?: { oid: string; size: number } }[];
  const entry = entries.find((e) => e.path === file);
  if (!entry) throw new Error(`${file} isn't in ${repo}`);
  return { size: entry.lfs?.size ?? entry.size, sha256: entry.lfs?.oid ?? null };
}
