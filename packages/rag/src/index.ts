export { chunkText, type Chunk, type ChunkOptions } from './chunk';
export { ftsQuery, reciprocalRankFusion } from './fuse';

/** File types the knowledge indexer reads (documents, data and code). */
export const INDEXABLE = /\.(pdf|docx|pptx|xlsx|txt|md|markdown|csv|tsv|json|ya?ml|toml|xml|html?|js|jsx|ts|tsx|mjs|cjs|py|rb|go|rs|java|kt|swift|c|h|cpp|hpp|cs|php|sh|sql|r|lua|dart|vue|svelte|css|scss|ini|log)$/i;
