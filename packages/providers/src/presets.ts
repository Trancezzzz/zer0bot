import type { ChatProvider } from '@zer0bot/core';
import { createOpenAICompatible, type OpenAICompatibleOptions } from './openai-compatible';

/** Services and local servers that speak the OpenAI Chat Completions API. */
export const COMPATIBLE_PRESETS: OpenAICompatibleOptions[] = [
  { id: 'openai', displayName: 'OpenAI', defaultBaseUrl: 'https://api.openai.com/v1', keyUrl: 'https://platform.openai.com/api-keys', openaiNative: true },
  // Cloud services with official OpenAI-compatible endpoints.
  { id: 'gemini', displayName: 'Google Gemini', defaultBaseUrl: 'https://generativelanguage.googleapis.com/v1beta/openai', keyUrl: 'https://aistudio.google.com/apikey' },
  { id: 'xai', displayName: 'xAI', defaultBaseUrl: 'https://api.x.ai/v1', keyUrl: 'https://console.x.ai' },
  { id: 'mistral', displayName: 'Mistral', defaultBaseUrl: 'https://api.mistral.ai/v1', keyUrl: 'https://console.mistral.ai/api-keys' },
  { id: 'groq', displayName: 'Groq', defaultBaseUrl: 'https://api.groq.com/openai/v1', keyUrl: 'https://console.groq.com/keys' },
  { id: 'deepseek', displayName: 'DeepSeek', defaultBaseUrl: 'https://api.deepseek.com/v1', keyUrl: 'https://platform.deepseek.com/api_keys' },
  { id: 'together', displayName: 'Together AI', defaultBaseUrl: 'https://api.together.xyz/v1', keyUrl: 'https://api.together.ai/settings/api-keys' },
  { id: 'fireworks', displayName: 'Fireworks AI', defaultBaseUrl: 'https://api.fireworks.ai/inference/v1', keyUrl: 'https://fireworks.ai/account/api-keys' },
  { id: 'cohere', displayName: 'Cohere', defaultBaseUrl: 'https://api.cohere.ai/compatibility/v1', keyUrl: 'https://dashboard.cohere.com/api-keys' },
  { id: 'perplexity', displayName: 'Perplexity', defaultBaseUrl: 'https://api.perplexity.ai', keyUrl: 'https://www.perplexity.ai/account/api/keys' },
  { id: 'openrouter', displayName: 'OpenRouter', defaultBaseUrl: 'https://openrouter.ai/api/v1', keyUrl: 'https://openrouter.ai/keys', oauth: true, headers: { 'HTTP-Referer': 'https://github.com/Trancezzzz/zer0bot', 'X-Title': 'zer0bot' } },
  { id: 'azure', displayName: 'Azure OpenAI', keyUrl: 'https://portal.azure.com/#view/Microsoft_Azure_ProjectOxford/CognitiveServicesHub/~/OpenAI', azure: true },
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
