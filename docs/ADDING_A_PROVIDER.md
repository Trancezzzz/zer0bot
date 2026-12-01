# Adding a provider

Provider adapters live in `packages/providers/src` and run in the Electron main process. Each one
translates between zer0bot's unified format (`packages/core/src/chat.ts`) and the provider's own
official API. Use the provider's official SDK or documented HTTP API only.

## 1. OpenAI-compatible services: one line

If the service has an official OpenAI-compatible endpoint, add a preset to
`packages/providers/src/presets.ts`:

```ts
{ id: 'acme', displayName: 'Acme AI', defaultBaseUrl: 'https://api.acme.ai/v1', keyUrl: 'https://acme.ai/keys' },
```

Options: `local: true` for servers on the user's machine (no key, counts as local for the privacy
rule), `headers` for fixed extra headers, `oauth: true` if it has an official PKCE flow (then add an
`OAuthProvider` in `apps/desktop/src/main/oauth.ts`). That's it: the Settings card, "Test
connection", model listing, streaming, tools, vision and retries all come from
`createOpenAICompatible`.

## 2. Anything else: implement `ChatProvider`

```ts
// packages/providers/src/acme.ts
import type { ChatProvider, Credentials, UnifiedChatRequest, UnifiedChunk } from '@zer0bot/core';
import { fetchWithRetry, joinUrl, sse } from './http';
import { enrich } from './registry';
import { errorMessage, isAbort, textOf } from './util';

const base = (c: Credentials) => c.baseUrl || 'https://api.acme.ai';

export const acme: ChatProvider = {
  id: 'acme',
  displayName: 'Acme AI',
  authMethods: ['api_key'],
  supports: { vision: false, tools: false, reasoning: false, json: false, embeddings: false, audio: false },

  async listModels(creds, signal) {
    const res = await fetchWithRetry(joinUrl(base(creds), '/v1/models'), { headers: { authorization: `Bearer ${creds.apiKey}` }, signal });
    const { data } = (await res.json()) as { data: { id: string }[] };
    // enrich() merges context window, pricing and capabilities from registry.json.
    return data.map((m) => enrich('acme', m.id));
  },

  async *streamChat(req: UnifiedChatRequest, creds, signal): AsyncGenerator<UnifiedChunk> {
    try {
      const res = await fetchWithRetry(joinUrl(base(creds), '/v1/generate'), {
        method: 'POST',
        headers: { authorization: `Bearer ${creds.apiKey}`, 'content-type': 'application/json' },
        body: JSON.stringify({
          model: req.model,
          system: req.system,
          messages: req.messages.map((m) => ({ role: m.role, text: textOf(m) })),
          stream: true,
        }),
        signal,
      });
      for await (const { data } of sse(res.body!)) {
        const e = JSON.parse(data) as { delta?: string; usage?: { in: number; out: number }; done?: boolean };
        if (e.delta) yield { type: 'text', delta: e.delta };
        if (e.usage) yield { type: 'usage', inputTokens: e.usage.in, outputTokens: e.usage.out };
        if (e.done) yield { type: 'finish', reason: 'stop' };
      }
    } catch (err) {
      if (isAbort(err, signal)) return yield { type: 'finish', reason: 'aborted' };
      yield { type: 'error', message: errorMessage(err) };
      yield { type: 'finish', reason: 'error' };
    }
  },
};
```

Then register it in `builtinProviders()` in `packages/providers/src/index.ts`.

Rules of thumb:

- Yield `text`, `reasoning`, `tool_call` (fully assembled), `citation`, `usage` and exactly one
  `finish`. Errors become an `error` chunk followed by `finish: 'error'`, never a thrown exception
  mid-stream (unless nothing has been yielded yet, so fallback chains can try the next model).
- `fetchWithRetry` handles timeouts, 429/5xx back-off and `Retry-After`; pass the `signal` through
  so Stop works.
- Never log request bodies or keys.

## 3. Registry entry (optional)

Add known models to `packages/providers/src/registry.json` (context window, max output,
capabilities, price per million tokens) so the picker shows badges and the Usage page shows cost.
Unknown models still work; they just show fewer details.

## 4. Tests (required)

Every adapter gets mocked-HTTP tests in `packages/providers/src/providers.test.ts` using MSW:

```ts
describe('acme', () => {
  it('streams text and usage', async () => {
    server.use(http.post('https://api.acme.ai/v1/generate', () => sseResponse([{ data: { delta: 'Hi' } }, { data: { usage: { in: 3, out: 1 } } }, { data: { done: true } }])));
    const chunks = await collect(acme.streamChat(req, { apiKey: 'k' }, signal()));
    expect(textFrom(chunks)).toBe('Hi');
    expect(chunks).toContainEqual({ type: 'usage', inputTokens: 3, outputTokens: 1 });
  });
});
```

Run `pnpm --filter @zer0bot/providers test`, then add a key in Settings → Providers and try it.
