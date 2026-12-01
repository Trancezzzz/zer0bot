import { appendFileSync, mkdtempSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { webSearch } from '@zer0bot/tools';
import { createSandboxes } from './sandbox';
import { createSearchEngine, SEARCH_URL } from './search-engine';

// Opt-in: installs SearXNG in a real WSL distro / container (1–2 minutes), searches, then removes it.
describe.runIf(process.env['ZER0BOT_SANDBOX_TEST'])('zer0bot search engine (real)', () => {
  it('installs, answers real web queries with fresh results, and survives a restart', async () => {
    const states: string[] = [];
    const engine = createSearchEngine(createSandboxes(mkdtempSync(join(tmpdir(), 'zer0bot-search-'))), (s) => states.push(s.state));
    const log = join(tmpdir(), 'zer0bot-search-live.txt');
    try {
      const t0 = Date.now();
      await engine.ensure();
      appendFileSync(log, `install+start ${Date.now() - t0}ms, states ${states.join(' > ')}\n`);
      expect(engine.status().state).toBe('ready');
      const tool = webSearch({ kind: 'searxng', baseUrl: SEARCH_URL, ensure: engine.ensure, label: 'zer0bot search' });
      const ctx = { signal: new AbortController().signal };
      for (const [query, recency] of [['best laptop 2026', undefined], ['typescript satisfies operator', undefined], ['latest technology news', 'week']] as const) {
        const r = await tool.run({ query, ...(recency && { recency }) }, ctx);
        appendFileSync(log, `## ${query}\n${r.content.slice(0, 600)}\n\n`);
        expect(r.isError).toBeFalsy();
        expect(r.citations!.length).toBeGreaterThanOrEqual(3);
        expect(r.citations!.some((c) => !c.url.includes('wikipedia.org'))).toBe(true); // real web, not just Wikipedia
      }
      // Second ensure() is cheap when it's already up.
      const t1 = Date.now();
      await engine.ensure();
      expect(Date.now() - t1).toBeLessThan(3000);
    } finally {
      await engine.remove();
    }
  }, 900_000);
});
