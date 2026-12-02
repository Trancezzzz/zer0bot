import { extractText } from './extract';
import { calculator, currencyConvert, dateTime, localFiles, readUrl, weather, webSearch, type SearchConfig, type Tool, type ToolResult, type UserPlace } from '@zer0bot/tools';

export interface ToolSettings {
  /** local = zer0bot's own SearXNG on this computer (the default). */
  search: { kind: 'local' | 'free' | 'tavily' | 'brave' | 'searxng'; baseUrl?: string } | null;
  grantedFolders: string[];
  trustedTools: string[];
  /** Tools the user chose "Always allow" for inside local-only chats (where sending data out asks by default). */
  trustedLocalTools?: string[];
  stepLimit: number;
}

/** Look-ups and the sandboxed (no network, no files) code runner: run without asking. */
export const AUTO_TRUSTED_TOOLS = ['web_search', 'read_url', 'date_time', 'weather', 'currency_convert', 'calculator', 'code_runner'];

/** Search works out of the box with the free, keyless sources. */
export const DEFAULT_TOOL_SETTINGS: ToolSettings = { search: { kind: 'local' }, grantedFolders: [], trustedTools: [...AUTO_TRUSTED_TOOLS], stepLimit: 25 };

/** Extra tool sources (code runner, knowledge, MCP) plug in here so the host stays testable. */
export interface ToolSource {
  tools(): Tool[] | Promise<Tool[]>;
}

/**
 * Chooses which tools a chat gets (everything configured) and runs them.
 */
export function createToolHost(opts: {
  settings: () => ToolSettings;
  searchKey: () => string | null;
  /** zer0bot's own search engine, when this computer can run it. */
  localSearch?: LocalSearch;
  sources?: ToolSource[];
  /** The user's place (Settings → General), for weather and time with no place given. */
  user?: () => UserPlace | null;
}) {
  function builtins(): Tool[] {
    const s = opts.settings();
    const out: Tool[] = [calculator as Tool, dateTime as Tool, readUrl as Tool, weather as Tool, currencyConvert as Tool];
    const chain = searchChain(s, opts.searchKey(), opts.localSearch);
    if (chain.length) out.push(webSearch(chain) as Tool);
    if (s.grantedFolders.length) out.push(localFiles(() => opts.settings().grantedFolders) as Tool);
    return out;
  }

  async function all(): Promise<Tool[]> {
    const extra = await Promise.all((opts.sources ?? []).map(async (src) => src.tools()));
    return [...builtins(), ...extra.flat()];
  }

  return {
    all,
    async select(mode: { tools?: boolean; extra?: Tool[] }): Promise<Tool[]> {
      if (!mode.tools) return mode.extra ?? [];
      const tools = await all();
      const byName = new Map([...tools, ...(mode.extra ?? [])].map((t) => [t.name, t]));
      return [...byName.values()];
    },
    needsApproval: (tool: Tool) => tool.risk !== 'none' && !opts.settings().trustedTools.includes(tool.name),
    async run(tool: Tool, argsJson: string, signal: AbortSignal): Promise<ToolResult> {
      let args: Record<string, unknown>;
      try {
        args = argsJson ? (JSON.parse(argsJson) as Record<string, unknown>) : {};
      } catch {
        return { content: `Invalid JSON arguments for ${tool.name}: ${argsJson.slice(0, 200)}`, isError: true };
      }
      try {
        return await tool.run(args, { signal, user: opts.user?.() ?? null, extract: (name, data) => extractText(name, 'application/pdf', Buffer.from(data)).then((r) => r.text) });
      } catch (err) {
        return { content: err instanceof Error ? err.message : String(err), isError: true };
      }
    },
  };
}

export type ToolHost = ReturnType<typeof createToolHost>;

export interface LocalSearch {
  url: string;
  /** Starts the engine if needed (`restart`: a search couldn't reach it); rejects fast while installing, so search falls through. */
  ensure: (restart?: boolean) => Promise<void>;
  usable: () => boolean;
}

/**
 * The backends web_search tries, in order: the chosen one first, then zer0bot's local engine (if
 * it's usable), then the free keyless sources, so a search always gets an answer.
 */
export function searchChain(s: ToolSettings, key: string | null, local?: LocalSearch): SearchConfig[] {
  if (!s.search) return [];
  const free: SearchConfig = { kind: 'free', lang: Intl.DateTimeFormat().resolvedOptions().locale.split('-')[0] };
  const mine: SearchConfig | null = local?.usable() ? { kind: 'searxng', baseUrl: local.url, ensure: local.ensure, label: 'zer0bot search' } : null;
  const chosen: SearchConfig | null =
    s.search.kind === 'local' ? mine
    : s.search.kind === 'free' ? null
    : s.search.kind === 'searxng' ? (s.search.baseUrl ? { kind: 'searxng', baseUrl: s.search.baseUrl } : null)
    : key ? { kind: s.search.kind, apiKey: key } : null;
  return [chosen, mine, free].filter((c, i, all): c is SearchConfig => c !== null && all.indexOf(c) === i);
}
