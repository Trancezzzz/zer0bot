import type { ChatProvider } from '@zer0bot/core';
import { anthropic } from './anthropic';
import { ollama } from './ollama';
import { compatibleProviders } from './presets';

export { anthropic } from './anthropic';
export { ollama, OLLAMA_DEFAULT_URL } from './ollama';
export { createOpenAICompatible } from './openai-compatible';
export { COMPATIBLE_PRESETS, customProvider } from './presets';
export { streamWithFallback, type Attempt } from './fallback';
export { lookupModel, registryModels, registryVersion, enrich } from './registry';
export { fetchWithRetry, HttpError } from './http';

/** All built-in providers, keyed by id. */
export function builtinProviders(): Map<string, ChatProvider> {
  return new Map([anthropic, ollama, ...compatibleProviders()].map((p) => [p.id, p]));
}
