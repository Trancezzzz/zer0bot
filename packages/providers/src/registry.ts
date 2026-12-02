import type { ModelCapabilities, ModelInfo } from '@zer0bot/core';
import bundled from './registry.json';

export type RegistryEntry = ModelInfo & { maxOutput?: number };

const entries = bundled.models as RegistryEntry[];
const byKey = new Map(entries.map((m) => [`${m.providerId}/${m.id}`, m]));

export const registryVersion = bundled.version;

export function lookupModel(providerId: string, modelId: string): RegistryEntry | undefined {
  return byKey.get(`${providerId}/${modelId}`);
}

export function registryModels(providerId: string): RegistryEntry[] {
  return entries.filter((m) => m.providerId === providerId);
}

const NO_CAPS: ModelCapabilities = { vision: false, tools: false, reasoning: false, local: false };

/** Merges a live model listing with bundled registry metadata (registry wins on pricing/capabilities). */
export function enrich(providerId: string, id: string, live: Partial<ModelInfo> = {}, defaults: Partial<ModelCapabilities> = {}): ModelInfo {
  const known = lookupModel(providerId, id);
  return {
    id,
    providerId,
    displayName: known?.displayName ?? live.displayName ?? id,
    contextWindow: known?.contextWindow ?? live.contextWindow,
    capabilities: known?.capabilities ?? { ...NO_CAPS, ...defaults, ...live.capabilities },
    pricing: known?.pricing ?? live.pricing,
    knowledge: known?.knowledge ?? live.knowledge,
  };
}
