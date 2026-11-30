import { eq } from 'drizzle-orm';
import type { ChatProvider, Credentials, ModelInfo, ProviderSummary } from '@zer0bot/core';
import { builtinProviders, COMPATIBLE_PRESETS, customProvider, enrich, registryModels } from '@zer0bot/providers';
import type { Db } from './db';
import { providers as providersTable } from './db/schema';
import type { SecretStore } from './secrets';

const LOCAL_BUILTINS = new Set(['ollama', ...COMPATIBLE_PRESETS.filter((p) => p.local).map((p) => p.id)]);
const MODEL_TTL_MS = 5 * 60_000;
/** Failed listings are remembered briefly so an offline server isn't re-probed on every send. */
const FAILURE_TTL_MS = 30_000;

export function createProviderService(db: Db, secrets: SecretStore, extra: ChatProvider[] = []) {
  const builtins = builtinProviders();
  for (const p of extra) builtins.set(p.id, p);
  const modelCache = new Map<string, { at: number; models: ModelInfo[] }>();
  const failureCache = new Map<string, { at: number; error: Error }>();

  const rows = () => db.select().from(providersTable).all();
  const row = (id: string) => db.select().from(providersTable).where(eq(providersTable.id, id)).get();

  function resolve(id: string): { provider: ChatProvider; local: boolean; custom: boolean } | null {
    const b = builtins.get(id);
    if (b) return { provider: b, local: LOCAL_BUILTINS.has(id) || id === 'builtin', custom: false };
    const r = row(id);
    if (!r) return null;
    const local = r.kind === 'custom-local';
    return { provider: customProvider(r.id, r.displayName, local), local, custom: true };
  }

  function credentials(id: string): Credentials {
    const r = row(id);
    return { apiKey: secrets.get(id) ?? undefined, baseUrl: r?.baseUrl ?? undefined, headers: r?.headers ?? undefined };
  }

  const service = {
    isLocal: (id: string) => resolve(id)?.local ?? false,

    get(id: string) {
      const r = resolve(id);
      if (!r) throw new Error(`Unknown provider: ${id}`);
      return { ...r, creds: credentials(id) };
    },

    list(): ProviderSummary[] {
      const saved = new Map(rows().map((r) => [r.id, r]));
      const ids = [...builtins.keys(), ...[...saved.keys()].filter((id) => !builtins.has(id))];
      return ids.map((id) => {
        const { provider, local, custom } = resolve(id)!;
        const r = saved.get(id);
        return {
          id,
          displayName: provider.displayName,
          authMethods: provider.authMethods,
          keyUrl: provider.keyUrl,
          baseUrl: r?.baseUrl ?? null,
          enabled: r?.enabled ?? true,
          custom,
          local,
          masked: secrets.masked(id),
          modelIds: r?.modelIds ?? [],
          oauth: provider.authMethods.includes('oauth'),
        };
      });
    },

    configure(input: { providerId: string; baseUrl?: string | null; headers?: Record<string, string>; enabled?: boolean; modelIds?: string[] }) {
      const r = resolve(input.providerId);
      if (!r) throw new Error(`Unknown provider: ${input.providerId}`);
      const existing = row(input.providerId);
      const values = {
        id: input.providerId,
        kind: existing?.kind ?? input.providerId,
        displayName: r.provider.displayName,
        baseUrl: input.baseUrl === undefined ? (existing?.baseUrl ?? null) : input.baseUrl,
        headers: input.headers ?? existing?.headers ?? null,
        enabled: input.enabled ?? existing?.enabled ?? true,
        modelIds: input.modelIds ?? existing?.modelIds ?? null,
      };
      db.insert(providersTable).values(values).onConflictDoUpdate({ target: providersTable.id, set: values }).run();
      service.invalidate(input.providerId);
    },

    addCustom(input: { displayName: string; baseUrl: string; local?: boolean }) {
      const id = `custom-${crypto.randomUUID().slice(0, 8)}`;
      db.insert(providersTable)
        .values({ id, kind: input.local ? 'custom-local' : 'custom', displayName: input.displayName, baseUrl: input.baseUrl })
        .run();
      return { id };
    },

    remove(id: string) {
      db.delete(providersTable).where(eq(providersTable.id, id)).run();
      secrets.delete(id);
      modelCache.delete(id);
    },

    invalidate(id: string) {
      modelCache.delete(id);
      failureCache.delete(id);
    },

    /** Lists models; falls back to the bundled registry if the live listing fails. */
    async models(id: string, force = false): Promise<ModelInfo[]> {
      const hit = modelCache.get(id);
      if (!force && hit && Date.now() - hit.at < MODEL_TTL_MS) return hit.models;
      const failed = failureCache.get(id);
      if (!force && failed && Date.now() - failed.at < FAILURE_TTL_MS) throw failed.error;
      const { provider, creds, local } = service.get(id);
      // A manual list wins (Azure deployments, services without a models endpoint).
      const manual = row(id)?.modelIds;
      if (manual?.length) {
        const models = manual.map((m) => enrich(id, m, {}, { local }));
        modelCache.set(id, { at: Date.now(), models });
        return models;
      }
      if (!local && !creds.apiKey && provider.authMethods.includes('api_key') && !creds.baseUrl) return [];
      let models: ModelInfo[];
      try {
        models = await provider.listModels(creds, AbortSignal.timeout(15_000));
      } catch (err) {
        models = registryModels(id);
        if (!models.length) {
          failureCache.set(id, { at: Date.now(), error: err instanceof Error ? err : new Error(String(err)) });
          throw err;
        }
      }
      failureCache.delete(id);
      modelCache.set(id, { at: Date.now(), models });
      return models;
    },

    async test(id: string) {
      try {
        const models = await service.models(id, true);
        return { ok: true, models: models.length };
      } catch (err) {
        return { ok: false, models: 0, error: err instanceof Error ? err.message : String(err) };
      }
    },

    /** Providers that are enabled and either local or have a key. */
    configured(): ProviderSummary[] {
      return service.list().filter((p) => p.enabled && (p.local || p.masked || p.custom || p.authMethods.includes('none')));
    },
  };
  return service;
}

export type ProviderService = ReturnType<typeof createProviderService>;
