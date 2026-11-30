import type { ChatProvider } from '@zer0bot/core';
import { createOpenAICompatible, type OpenAICompatibleOptions } from './openai-compatible';

/** Services and local servers that speak the OpenAI Chat Completions API. */
export const COMPATIBLE_PRESETS: OpenAICompatibleOptions[] = [
  { id: 'openai', displayName: 'OpenAI', defaultBaseUrl: 'https://api.openai.com/v1', keyUrl: 'https://platform.openai.com/api-keys', openaiNative: true },
  // Local servers (no key, data never leaves the machine).
  { id: 'lmstudio', displayName: 'LM Studio', defaultBaseUrl: 'http://127.0.0.1:1234/v1', local: true },
  { id: 'llamacpp', displayName: 'llama.cpp server', defaultBaseUrl: 'http://127.0.0.1:8080/v1', local: true },
  { id: 'vllm', displayName: 'vLLM', defaultBaseUrl: 'http://127.0.0.1:8000/v1', local: true },
  { id: 'localai', displayName: 'LocalAI', defaultBaseUrl: 'http://127.0.0.1:8080/v1', local: true },
  { id: 'jan', displayName: 'Jan', defaultBaseUrl: 'http://127.0.0.1:1337/v1', local: true },
];

export const compatibleProviders = (): ChatProvider[] => COMPATIBLE_PRESETS.map(createOpenAICompatible);

/** A user-defined endpoint (Settings → Providers → Custom). */
export const customProvider = (id: string, displayName: string, local = false) =>
  createOpenAICompatible({ id, displayName, local });
