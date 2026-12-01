import { calculator, currencyConvert, dateTime, localFiles, readUrl, weather, webSearch, type SearchConfig, type Tool, type ToolResult } from '@zer0bot/tools';

export interface ToolSettings {
  search: { kind: 'free' | 'tavily' | 'brave' | 'searxng'; baseUrl?: string } | null;
  grantedFolders: string[];
  trustedTools: string[];
  stepLimit: number;
}

/** Search works out of the box with the free, keyless sources. */
export const DEFAULT_TOOL_SETTINGS: ToolSettings = { search: { kind: 'free' }, grantedFolders: [], trustedTools: [], stepLimit: 10 };

/** Tools the Search toggle turns on (looking things up), as opposed to everything under Tools. */
const LOOKUP_TOOLS = new Set(['web_search', 'read_url', 'date_time', 'weather', 'currency_convert']);

/** Extra tool sources (code runner, knowledge, MCP) plug in here so the host stays testable. */
export interface ToolSource {
  tools(): Tool[] | Promise<Tool[]>;
}

/**
 * Chooses which tools a chat gets and runs them. "Search" turns on just the web tools; "Tools"
 * turns on everything that's configured.
 */
export function createToolHost(opts: {
  settings: () => ToolSettings;
  searchKey: () => string | null;
  sources?: ToolSource[];
}) {
  function builtins(): Tool[] {
    const s = opts.settings();
    const out: Tool[] = [calculator as Tool, dateTime as Tool, readUrl as Tool, weather as Tool, currencyConvert as Tool];
    const search = searchConfig(s, opts.searchKey());
    if (search) out.push(webSearch(search) as Tool);
    if (s.grantedFolders.length) out.push(localFiles(() => opts.settings().grantedFolders) as Tool);
    return out;
  }

  async function all(): Promise<Tool[]> {
    const extra = await Promise.all((opts.sources ?? []).map(async (src) => src.tools()));
    return [...builtins(), ...extra.flat()];
  }

  return {
    all,
    async select(mode: { tools?: boolean; search?: boolean; extra?: Tool[] }): Promise<Tool[]> {
      if (!mode.tools && !mode.search) return mode.extra ?? [];
      const tools = mode.tools ? await all() : builtins().filter((t) => LOOKUP_TOOLS.has(t.name));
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
        return await tool.run(args, { signal });
      } catch (err) {
        return { content: err instanceof Error ? err.message : String(err), isError: true };
      }
    },
  };
}

export type ToolHost = ReturnType<typeof createToolHost>;

export function searchConfig(s: ToolSettings, key: string | null): SearchConfig | null {
  if (!s.search) return null;
  if (s.search.kind === 'free') return { kind: 'free', lang: Intl.DateTimeFormat().resolvedOptions().locale.split('-')[0] };
  if (s.search.kind === 'searxng') return s.search.baseUrl ? { kind: 'searxng', baseUrl: s.search.baseUrl } : null;
  return key ? { kind: s.search.kind, apiKey: key } : null;
}
