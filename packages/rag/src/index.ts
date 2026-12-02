export { chunkText, type Chunk, type ChunkOptions } from './chunk';
export { ftsQuery, reciprocalRankFusion } from './fuse';

/** File types the knowledge indexer reads (documents, data and code). */
export const INDEXABLE =
  /\.(pdf|docx|pptx|xlsx|zip|ipynb|txt|md|markdown|mdx|rst|tex|csv|tsv|json|jsonl|ya?ml|toml|xml|html?|js|jsx|ts|tsx|mjs|cjs|astro|py|rb|go|rs|java|kt|kts|scala|groovy|gradle|clj|ex|exs|erl|hs|ml|fs|swift|m|mm|c|h|cc|cpp|hpp|cs|php|pl|jl|sh|bash|zsh|ps1|sql|prisma|graphql|proto|tf|hcl|nix|r|lua|dart|zig|sol|vue|svelte|css|scss|less|ini|cfg|conf|properties|log)$/i;
