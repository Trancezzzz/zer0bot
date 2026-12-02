import type { CatalogEntry } from '@zer0bot/core';

const GB = 1024 ** 3;

/** Recommended GGUF models (Q4_K_M quantisations, verified on Hugging Face). Exact size/sha256 are fetched at download time. */
export const CATALOG: CatalogEntry[] = [
  // Qwen 3.5 (Feb 2026, Apache-2.0): the strongest small open models right now.
  {
    id: 'qwen3.5-0.8b', name: 'Qwen 3.5 0.8B', family: 'Qwen', params: '0.8B', size: 0.5 * GB, contextWindow: 262_144,
    description: 'The smallest current model. Instant replies on any computer; fine for quick questions and rewording.',
    repo: 'unsloth/Qwen3.5-0.8B-GGUF', file: 'Qwen3.5-0.8B-Q4_K_M.gguf', tags: ['fast'],
  },
  {
    id: 'qwen3.5-2b', name: 'Qwen 3.5 2B', family: 'Qwen', params: '2B', size: 1.19 * GB, contextWindow: 262_144,
    description: 'Small and quick, and much smarter than older 2–3B models. A good pick for laptops without a graphics card.',
    repo: 'unsloth/Qwen3.5-2B-GGUF', file: 'Qwen3.5-2B-Q4_K_M.gguf', tags: ['fast', 'general'],
  },
  {
    id: 'qwen3.5-4b', name: 'Qwen 3.5 4B', family: 'Qwen', params: '4B', size: 2.55 * GB, contextWindow: 262_144,
    description: 'The best all-rounder that fits most computers: reasoning, writing, code and tool use, with a very long context.',
    repo: 'unsloth/Qwen3.5-4B-GGUF', file: 'Qwen3.5-4B-Q4_K_M.gguf', tags: ['general', 'coding'], recommended: true,
  },
  {
    id: 'qwen3.5-9b', name: 'Qwen 3.5 9B', family: 'Qwen', params: '9B', size: 5.29 * GB, contextWindow: 262_144,
    description: 'Noticeably smarter for harder questions and longer code, if you have 8 GB of graphics memory or plenty of RAM.',
    repo: 'unsloth/Qwen3.5-9B-GGUF', file: 'Qwen3.5-9B-Q4_K_M.gguf', tags: ['general', 'coding'],
  },
  // Gemma 4 (Google; Gemma terms of use).
  {
    id: 'gemma-4-e2b', name: 'Gemma 4 E2B', family: 'Gemma', params: 'E2B', size: 2.89 * GB, contextWindow: 131_072,
    description: 'Google’s efficient small model: friendly, well-written answers and strong in many languages.',
    repo: 'unsloth/gemma-4-E2B-it-GGUF', file: 'gemma-4-E2B-it-Q4_K_M.gguf', tags: ['general'],
  },
  {
    id: 'gemma-4-e4b', name: 'Gemma 4 E4B', family: 'Gemma', params: 'E4B', size: 4.64 * GB, contextWindow: 131_072,
    description: 'The bigger efficient Gemma: better reasoning and writing while staying light enough for most laptops.',
    repo: 'unsloth/gemma-4-E4B-it-GGUF', file: 'gemma-4-E4B-it-Q4_K_M.gguf', tags: ['general'],
  },
  // Uncensored: Qwen 3.5 with refusals removed ("abliterated" by huihui-ai, Apache-2.0). Fewer
  // guardrails means it will also answer things it shouldn't; slightly lower scores than the originals.
  {
    id: 'qwen3.5-2b-abliterated', name: 'Qwen 3.5 2B Uncensored', family: 'Qwen', params: '2B', size: 1.18 * GB, contextWindow: 262_144,
    description: 'Qwen 3.5 2B without refusals. Small and fast; answers directly instead of declining. Use responsibly.',
    repo: 'mradermacher/Huihui-Qwen3.5-2B-abliterated-GGUF', file: 'Huihui-Qwen3.5-2B-abliterated.Q4_K_M.gguf', tags: ['uncensored', 'fast'],
  },
  {
    id: 'qwen3.5-4b-abliterated', name: 'Qwen 3.5 4B Uncensored', family: 'Qwen', params: '4B', size: 2.52 * GB, contextWindow: 262_144,
    description: 'The best small uncensored model: Qwen 3.5 4B without refusals, Apache-2.0, a good base to fine-tune your own. Use responsibly.',
    repo: 'mradermacher/Huihui-Qwen3.5-4B-abliterated-GGUF', file: 'Huihui-Qwen3.5-4B-abliterated.Q4_K_M.gguf', tags: ['uncensored', 'general'],
  },
  {
    id: 'qwen3.5-9b-abliterated', name: 'Qwen 3.5 9B Uncensored', family: 'Qwen', params: '9B', size: 5.24 * GB, contextWindow: 262_144,
    description: 'Qwen 3.5 9B without refusals: the smartest uncensored option here, for computers with 8 GB+ of graphics memory. Use responsibly.',
    repo: 'mradermacher/Huihui-Qwen3.5-9B-abliterated-GGUF', file: 'Huihui-Qwen3.5-9B-abliterated.Q4_K_M.gguf', tags: ['uncensored', 'general'],
  },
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
    repo: 'bartowski/Llama-3.2-3B-Instruct-GGUF', file: 'Llama-3.2-3B-Instruct-Q4_K_M.gguf', tags: ['general'],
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
