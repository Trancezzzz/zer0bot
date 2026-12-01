import { join } from 'node:path';
import { afterAll, describe, expect, it } from 'vitest';
import type { McpServerConfig } from '@zer0bot/core';
import { createMcp } from './mcp';

const fixture = join(import.meta.dirname, '../../e2e/fixtures/mcp-add-server.mjs');
let servers: McpServerConfig[] = [{ id: 'a1', name: 'Adder', transport: 'stdio', command: 'node', args: [fixture], enabled: true }];
const mcp = createMcp({ servers: () => servers, secretsFor: () => ({}), onChange: () => {}, version: 'test' });
afterAll(() => mcp.dispose());
const signal = () => new AbortController().signal;

// These spawn a real MCP server process and load the SDK on first connect: allow for a busy machine.
describe('MCP client', { timeout: 30_000 }, () => {
  it('connects over stdio, lists namespaced tools and calls them', async () => {
    const tools = await mcp.tools();
    expect(tools.map((t) => [t.name, t.risk])).toEqual([['mcp_adder_add', 'execute']]);
    expect(tools[0]!.description).toContain('[MCP: Adder] Add two numbers');
    expect(await tools[0]!.run({ a: 2, b: 40 }, { signal: signal() })).toEqual({ content: '42', isError: false });
    expect(await tools[0]!.run({ a: 'x' }, { signal: signal() })).toMatchObject({ isError: true });
    expect(mcp.status()).toEqual([expect.objectContaining({ id: 'a1', status: 'connected', tools: [expect.objectContaining({ name: 'mcp_adder_add' })] })]);
  });

  it('reports servers that fail to start, and hides disabled ones', async () => {
    servers = [...servers, { id: 'bad', name: 'Broken', transport: 'stdio', command: 'definitely-not-a-real-command-zer0', enabled: true }];
    const tools = await mcp.tools();
    expect(tools.map((t) => t.name)).toEqual(['mcp_adder_add']);
    expect(mcp.status().find((s) => s.id === 'bad')).toMatchObject({ status: 'error' });
    servers = servers.map((s) => ({ ...s, enabled: false }));
    expect(await mcp.tools()).toEqual([]);
    expect(mcp.status().every((s) => s.status === 'disabled')).toBe(true);
  });
});
