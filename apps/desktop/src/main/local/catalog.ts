import type { CatalogEntry } from '@zer0bot/core';

const GB = 1024 ** 3;

/** Recommended GGUF models (Q4_K_M quantisations, verified on Hugging Face). Exact size/sha256 are fetched at download time. */
export const CATALOG: CatalogEntry[] = [
  // Qwen 3.5 (Feb 2026, Apache-2.0): the strongest small open models right now.
  {
    id: 'qwen3.5-0.8b', name: 'Qwen 3.5 0.8B', family: 'Qwen', params: '0.8B', size: 0.5 * GB, contextWindow: 262_144, knowledge: '2026-02',
    description: 'The smallest current model. Instant replies on any computer; fine for quick questions and rewording.',
    repo: 'unsloth/Qwen3.5-0.8B-GGUF', file: 'Qwen3.5-0.8B-Q4_K_M.gguf', tags: ['fast'],
  },
  {
    id: 'qwen3.5-2b', name: 'Qwen 3.5 2B', family: 'Qwen', params: '2B', size: 1.19 * GB, contextWindow: 262_144, knowledge: '2026-02',
    description: 'Small and quick, and much smarter than older 2–3B models. A good pick for laptops without a graphics card.',
    repo: 'unsloth/Qwen3.5-2B-GGUF', file: 'Qwen3.5-2B-Q4_K_M.gguf', tags: ['fast', 'general'],
  },
  {
    id: 'qwen3.5-4b', name: 'Qwen 3.5 4B', family: 'Qwen', params: '4B', size: 2.55 * GB, contextWindow: 262_144, knowledge: '2026-02',
    description: 'The best all-rounder that fits most computers: reasoning, writing, code and tool use, with a very long context.',
    repo: 'unsloth/Qwen3.5-4B-GGUF', file: 'Qwen3.5-4B-Q4_K_M.gguf', tags: ['general', 'coding'], recommended: true,
  },
  {
    id: 'qwen3.5-9b', name: 'Qwen 3.5 9B', family: 'Qwen', params: '9B', size: 5.29 * GB, contextWindow: 262_144, knowledge: '2026-02',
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
    id: 'qwen3.5-2b-abliterated', name: 'Qwen 3.5 2B Uncensored', family: 'Qwen', params: '2B', size: 1.18 * GB, contextWindow: 262_144, knowledge: '2026-02',
    description: 'Qwen 3.5 2B without refusals. Small and fast; answers directly instead of declining. Use responsibly.',
    repo: 'mradermacher/Huihui-Qwen3.5-2B-abliterated-GGUF', file: 'Huihui-Qwen3.5-2B-abliterated.Q4_K_M.gguf', tags: ['uncensored', 'fast'],
  },
  {
    id: 'qwen3.5-4b-abliterated', name: 'Qwen 3.5 4B Uncensored', family: 'Qwen', params: '4B', size: 2.52 * GB, contextWindow: 262_144, knowledge: '2026-02',
    description: 'The best small uncensored model: Qwen 3.5 4B without refusals, Apache-2.0, a good base to fine-tune your own. Use responsibly.',
    repo: 'mradermacher/Huihui-Qwen3.5-4B-abliterated-GGUF', file: 'Huihui-Qwen3.5-4B-abliterated.Q4_K_M.gguf', tags: ['uncensored', 'general'],
  },
  {
    id: 'qwen3.5-9b-abliterated', name: 'Qwen 3.5 9B Uncensored', family: 'Qwen', params: '9B', size: 5.24 * GB, contextWindow: 262_144, knowledge: '2026-02',
    description: 'Qwen 3.5 9B without refusals: the smartest uncensored option here, for computers with 8 GB+ of graphics memory. Use responsibly.',
    repo: 'mradermacher/Huihui-Qwen3.5-9B-abliterated-GGUF', file: 'Huihui-Qwen3.5-9B-abliterated.Q4_K_M.gguf', tags: ['uncensored', 'general'],
  },
  // More current small models (all verified on Hugging Face, Dec 2026).
  {
    id: 'gemma-3-1b', name: 'Gemma 3 1B', family: 'Gemma', params: '1B', size: 0.75 * GB, contextWindow: 32_768, knowledge: '2025-03',
    description: 'Google’s tiny Gemma: tidy, friendly answers and very fast on any computer.',
    repo: 'unsloth/gemma-3-1b-it-GGUF', file: 'gemma-3-1b-it-Q4_K_M.gguf', tags: ['fast', 'writing'],
  },
  {
    id: 'qwen3-1.7b', name: 'Qwen 3 1.7B', family: 'Qwen', params: '1.7B', size: 1.03 * GB, contextWindow: 32_768, knowledge: '2025-04',
    description: 'Small model that can think before answering. Quick, and good at maths for its size.',
    repo: 'unsloth/Qwen3-1.7B-GGUF', file: 'Qwen3-1.7B-Q4_K_M.gguf', tags: ['fast', 'reasoning'],
  },
  {
    id: 'deepseek-r1-qwen-1.5b', name: 'DeepSeek R1 Distill 1.5B', family: 'DeepSeek', params: '1.5B', size: 1.04 * GB, contextWindow: 131_072, knowledge: '2025-01',
    description: 'A tiny reasoning model: shows its thinking step by step. Best at maths and logic puzzles.',
    repo: 'bartowski/DeepSeek-R1-Distill-Qwen-1.5B-GGUF', file: 'DeepSeek-R1-Distill-Qwen-1.5B-Q4_K_M.gguf', tags: ['reasoning', 'fast'],
  },
  {
    id: 'smollm3-3b', name: 'SmolLM3 3B', family: 'SmolLM', params: '3B', size: 1.78 * GB, contextWindow: 65_536, knowledge: '2025-07',
    description: 'Fully open (Apache-2.0, open data) 3B model with optional thinking. A clean base for your own fine-tunes.',
    repo: 'unsloth/SmolLM3-3B-GGUF', file: 'SmolLM3-3B-Q4_K_M.gguf', tags: ['general', 'reasoning'],
  },
  {
    id: 'qwen2.5-coder-3b', name: 'Qwen 2.5 Coder 3B', family: 'Qwen', params: '3B', size: 1.8 * GB, contextWindow: 32_768, knowledge: '2024-11',
    description: 'Small coding model: autocomplete-style help, explaining and fixing code on modest laptops.',
    repo: 'bartowski/Qwen2.5-Coder-3B-Instruct-GGUF', file: 'Qwen2.5-Coder-3B-Instruct-Q4_K_M.gguf', tags: ['coding', 'fast'],
  },
  {
    id: 'phi-4-mini', name: 'Phi 4 Mini', family: 'Phi', params: '3.8B', size: 2.32 * GB, contextWindow: 131_072, knowledge: '2025-02',
    description: 'Microsoft’s small model: strong maths, logic and instruction following, MIT licence.',
    repo: 'bartowski/microsoft_Phi-4-mini-instruct-GGUF', file: 'microsoft_Phi-4-mini-instruct-Q4_K_M.gguf', tags: ['reasoning', 'general'],
  },
  {
    id: 'qwen3-4b-2507', name: 'Qwen 3 4B Instruct 2507', family: 'Qwen', params: '4B', size: 2.33 * GB, contextWindow: 262_144, knowledge: '2025-08',
    description: 'Fast, no-thinking Qwen 3: answers straight away, with good tool use and a long context.',
    repo: 'unsloth/Qwen3-4B-Instruct-2507-GGUF', file: 'Qwen3-4B-Instruct-2507-Q4_K_M.gguf', tags: ['general', 'coding'],
  },
  {
    id: 'mistral-7b-v0.3', name: 'Mistral 7B Instruct v0.3', family: 'Mistral', params: '7B', size: 4.07 * GB, contextWindow: 32_768, knowledge: '2024-05',
    description: 'Classic, dependable 7B with natural writing and native tool calling. Apache-2.0.',
    repo: 'bartowski/Mistral-7B-Instruct-v0.3-GGUF', file: 'Mistral-7B-Instruct-v0.3-Q4_K_M.gguf', tags: ['general', 'writing'],
  },
  {
    id: 'deepseek-r1-qwen-7b', name: 'DeepSeek R1 Distill 7B', family: 'DeepSeek', params: '7B', size: 4.36 * GB, contextWindow: 131_072, knowledge: '2025-01',
    description: 'Thinks carefully before answering: much stronger at maths, logic and tricky code. Slower replies.',
    repo: 'bartowski/DeepSeek-R1-Distill-Qwen-7B-GGUF', file: 'DeepSeek-R1-Distill-Qwen-7B-Q4_K_M.gguf', tags: ['reasoning', 'coding'],
  },
  {
    id: 'qwen2.5-0.5b', name: 'Qwen 2.5 0.5B Instruct', family: 'Qwen', params: '0.5B', size: 0.4 * GB, contextWindow: 32_768, knowledge: '2024-09',
    description: 'Tiny and very fast. Good for quick questions, summaries and trying things out.',
    repo: 'bartowski/Qwen2.5-0.5B-Instruct-GGUF', file: 'Qwen2.5-0.5B-Instruct-Q4_K_M.gguf', tags: ['fast'],
  },
  {
    id: 'llama-3.2-1b', name: 'Llama 3.2 1B Instruct', family: 'Llama', params: '1B', size: 0.81 * GB, contextWindow: 131_072, knowledge: '2024-09',
    description: 'Small, quick and multilingual. Runs comfortably on almost any laptop.',
    repo: 'bartowski/Llama-3.2-1B-Instruct-GGUF', file: 'Llama-3.2-1B-Instruct-Q4_K_M.gguf', tags: ['fast'],
  },
  {
    id: 'gemma-2-2b', name: 'Gemma 2 2B Instruct', family: 'Gemma', params: '2B', size: 1.71 * GB, contextWindow: 8192, knowledge: '2024-07',
    description: 'Well-rounded small model with clear, friendly writing.',
    repo: 'bartowski/gemma-2-2b-it-GGUF', file: 'gemma-2-2b-it-Q4_K_M.gguf', tags: ['writing'],
  },
  {
    id: 'llama-3.2-3b', name: 'Llama 3.2 3B Instruct', family: 'Llama', params: '3B', size: 2.02 * GB, contextWindow: 131_072, knowledge: '2024-09',
    description: 'The best everyday pick for most laptops: capable, fast, long context.',
    repo: 'bartowski/Llama-3.2-3B-Instruct-GGUF', file: 'Llama-3.2-3B-Instruct-Q4_K_M.gguf', tags: ['general'],
  },
  {
    id: 'phi-3.5-mini', name: 'Phi 3.5 Mini Instruct', family: 'Phi', params: '3.8B', size: 2.39 * GB, contextWindow: 131_072, knowledge: '2024-08',
    description: 'Strong reasoning and maths for its size.',
    repo: 'bartowski/Phi-3.5-mini-instruct-GGUF', file: 'Phi-3.5-mini-instruct-Q4_K_M.gguf', tags: ['reasoning'],
  },
  {
    id: 'qwen2.5-7b', name: 'Qwen 2.5 7B Instruct', family: 'Qwen', params: '7B', size: 4.68 * GB, contextWindow: 32_768, knowledge: '2024-09',
    description: 'Noticeably smarter all-rounder. Wants a GPU with 6 GB+ or 16 GB of RAM.',
    repo: 'bartowski/Qwen2.5-7B-Instruct-GGUF', file: 'Qwen2.5-7B-Instruct-Q4_K_M.gguf', tags: ['general'],
  },
  {
    id: 'qwen2.5-coder-7b', name: 'Qwen 2.5 Coder 7B Instruct', family: 'Qwen', params: '7B', size: 4.68 * GB, contextWindow: 32_768, knowledge: '2024-09',
    description: 'Tuned for writing, explaining and fixing code.',
    repo: 'bartowski/Qwen2.5-Coder-7B-Instruct-GGUF', file: 'Qwen2.5-Coder-7B-Instruct-Q4_K_M.gguf', tags: ['coding'],
  },
  {
    id: 'llama-3.1-8b', name: 'Llama 3.1 8B Instruct', family: 'Llama', params: '8B', size: 4.92 * GB, contextWindow: 131_072, knowledge: '2024-07',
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
