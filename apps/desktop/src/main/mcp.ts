// The SDK loads on first connect, so startup doesn't pay for it when no MCP server is configured.
import type { Client } from '@modelcontextprotocol/sdk/client/index.js';
import type { McpServerConfig, McpServerStatus } from '@zer0bot/core';
import { safeToolName, type Tool } from '@zer0bot/tools';

type Conn = { client: Client; tools: Tool[]; status: McpServerStatus['status']; error?: string };

/**
 * MCP client: connects to the user's MCP servers (stdio or Streamable HTTP), lists their tools and
 * exposes them to agents. Every MCP tool is "execute" risk, so it asks before running unless trusted.
 */
export function createMcp(opts: {
  servers: () => McpServerConfig[];
  /** Secret env vars / headers, stored encrypted (they often hold tokens). */
  secretsFor: (id: string) => { env?: Record<string, string>; headers?: Record<string, string> };
  onChange: () => void;
  version: string;
}) {
  const conns = new Map<string, Conn>();
  const connecting = new Map<string, Promise<void>>();

  const toolName = (server: McpServerConfig, tool: string) => safeToolName(`mcp_${server.name.toLowerCase().replace(/[^a-z0-9]+/g, '_').slice(0, 20)}_${tool}`);

  async function connect(server: McpServerConfig) {
    await disconnect(server.id);
    conns.set(server.id, { client: null as never, tools: [], status: 'connecting' });
    opts.onChange();
    const secret = opts.secretsFor(server.id);
    const [{ Client }, { StdioClientTransport }, { StreamableHTTPClientTransport }] = await Promise.all([
      import('@modelcontextprotocol/sdk/client/index.js'),
      import('@modelcontextprotocol/sdk/client/stdio.js'),
      import('@modelcontextprotocol/sdk/client/streamableHttp.js'),
    ]);
    const transport =
      server.transport === 'stdio'
        ? new StdioClientTransport({
            command: server.command ?? '',
            args: server.args ?? [],
            // Only the env the user configured plus PATH-ish basics; not zer0bot's whole environment.
            env: { ...pickEnv(['PATH', 'Path', 'PATHEXT', 'SYSTEMROOT', 'SystemRoot', 'HOME', 'USERPROFILE', 'APPDATA', 'LOCALAPPDATA', 'TEMP', 'TMP']), ...server.env, ...secret.env },
            stderr: 'ignore',
          })
        : new StreamableHTTPClientTransport(new URL(server.url ?? ''), { requestInit: { headers: { ...server.headers, ...secret.headers } } });
    const client = new Client({ name: 'zer0bot', version: opts.version });
    try {
      await client.connect(transport);
      const { tools } = await client.listTools();
      const wrapped: Tool[] = tools.map((t) => ({
        name: toolName(server, t.name),
        title: `${t.title ?? t.name} (${server.name})`,
        risk: 'execute',
        description: `[MCP: ${server.name}] ${t.description ?? t.name}`.slice(0, 1024),
        parameters: (t.inputSchema as Record<string, unknown>) ?? { type: 'object', properties: {} },
        async run(args, ctx) {
          const res = await client.callTool({ name: t.name, arguments: args }, undefined, { signal: ctx.signal, timeout: 120_000 });
          const parts = (res.content as { type: string; text?: string; resource?: { text?: string; uri?: string } }[] | undefined) ?? [];
          const text = parts
            .map((p) => (p.type === 'text' ? p.text : p.type === 'resource' ? (p.resource?.text ?? p.resource?.uri) : `[${p.type} content]`))
            .filter(Boolean)
            .join('\n');
          return { content: (text || JSON.stringify(res.structuredContent ?? {})).slice(0, 50_000), isError: !!res.isError };
        },
      }));
      conns.set(server.id, { client, tools: wrapped, status: 'connected' });
      transport.onclose = () => {
        const c = conns.get(server.id);
        if (c?.client === client) conns.set(server.id, { ...c, status: 'disconnected', tools: [] });
        opts.onChange();
      };
    } catch (err) {
      await client.close().catch(() => {});
      conns.set(server.id, { client: null as never, tools: [], status: 'error', error: err instanceof Error ? err.message : String(err) });
    }
    opts.onChange();
  }

  async function disconnect(id: string) {
    const c = conns.get(id);
    conns.delete(id);
    if (c?.client) await c.client.close().catch(() => {});
  }

  /** Connects enabled servers that aren't connected yet (in parallel). */
  async function ensure() {
    await Promise.all(
      opts
        .servers()
        .filter((s) => s.enabled && !['connected', 'connecting'].includes(conns.get(s.id)?.status ?? ''))
        .map((s) => {
          const p = connecting.get(s.id) ?? connect(s).finally(() => connecting.delete(s.id));
          connecting.set(s.id, p);
          return p;
        }),
    );
  }

  return {
    /** ToolSource for the tool host. */
    async tools(): Promise<Tool[]> {
      await ensure();
      const enabled = new Set(opts.servers().filter((s) => s.enabled).map((s) => s.id));
      return [...conns].filter(([id]) => enabled.has(id)).flatMap(([, c]) => c.tools);
    },
    status(): McpServerStatus[] {
      return opts.servers().map((s) => {
        const c = conns.get(s.id);
        return { id: s.id, status: s.enabled ? (c?.status ?? 'disconnected') : 'disabled', error: c?.error, tools: (c?.tools ?? []).map((t) => ({ name: t.name, title: t.title })) };
      });
    },
    reconnect: (id: string) => {
      const s = opts.servers().find((x) => x.id === id);
      return s ? connect(s) : Promise.resolve();
    },
    disconnect,
    async dispose() {
      await Promise.all([...conns.keys()].map(disconnect));
    },
  };
}

export type Mcp = ReturnType<typeof createMcp>;

const pickEnv = (keys: string[]) => Object.fromEntries(keys.flatMap((k) => (process.env[k] ? [[k, process.env[k]!]] : [])));
