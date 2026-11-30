import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import type { ChatProvider } from '@zer0bot/core';
import { openDatabase } from './db';
import { createProviderService } from './providers-service';
import { createSecretStore } from './secrets';

const cipher = { isAvailable: () => true, encrypt: (s: string) => Buffer.from(s), decrypt: (b: Buffer) => b.toString() };
const setup = () => {
  const db = openDatabase(':memory:', join(import.meta.dirname, '../../drizzle'));
  const secrets = createSecretStore(db, cipher);
  return { secrets, svc: createProviderService(db, secrets) };
};

describe('provider service', () => {
  it('lists builtins without leaking keys', () => {
    const { svc, secrets } = setup();
    secrets.set('openai', 'sk-realsecretvalue9999');
    const list = svc.list();
    expect(list.map((p) => p.id)).toEqual(expect.arrayContaining(['anthropic', 'openai', 'ollama', 'lmstudio']));
    expect(JSON.stringify(list)).not.toContain('realsecret');
    expect(list.find((p) => p.id === 'openai')?.masked).toBe('sk-…9999');
    expect(list.find((p) => p.id === 'ollama')?.local).toBe(true);
  });

  it('adds, configures and removes custom endpoints', () => {
    const { svc } = setup();
    const { id } = svc.addCustom({ displayName: 'My box', baseUrl: 'http://10.0.0.2:8000/v1', local: true });
    expect(svc.isLocal(id)).toBe(true);
    svc.configure({ providerId: id, baseUrl: 'http://10.0.0.3:8000/v1' });
    expect(svc.get(id).creds.baseUrl).toBe('http://10.0.0.3:8000/v1');
    svc.remove(id);
    expect(svc.list().some((p) => p.id === id)).toBe(false);
  });

  it('falls back to the bundled registry when listing fails', async () => {
    const db = openDatabase(':memory:', join(import.meta.dirname, '../../drizzle'));
    const secrets = createSecretStore(db, cipher);
    const broken: ChatProvider = {
      id: 'anthropic', displayName: 'Anthropic', authMethods: ['api_key'],
      supports: { vision: true, tools: true, reasoning: true, json: true, embeddings: false, audio: false },
      listModels: () => Promise.reject(new Error('offline')),
      streamChat: async function* () {},
    };
    const svc = createProviderService(db, secrets, [broken]);
    expect(await svc.models('anthropic')).toEqual([]); // no key yet
    secrets.set('anthropic', 'sk-ant-xxxxxxxx1234');
    const models = await svc.models('anthropic');
    expect(models.some((m) => m.id === 'claude-opus-5-5')).toBe(true);
  });

  it('uses a manual model list when set (Azure deployments, etc.)', async () => {
    const { svc, secrets } = setup();
    secrets.set('azure', 'azure-key-123456789');
    svc.configure({ providerId: 'azure', baseUrl: 'https://res.openai.azure.com', modelIds: ['gpt-4o', 'my-deploy'] });
    expect((await svc.models('azure')).map((m) => m.id)).toEqual(['gpt-4o', 'my-deploy']);
    expect(svc.list().find((p) => p.id === 'azure')).toMatchObject({ modelIds: ['gpt-4o', 'my-deploy'], oauth: false });
    expect(svc.list().find((p) => p.id === 'openrouter')?.oauth).toBe(true);
  });
});
