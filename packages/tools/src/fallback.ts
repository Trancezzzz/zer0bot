import type { ToolDef } from '@zer0bot/core';

/**
 * Text-based tool calling for models without native function calling: the tools are described in
 * the system prompt and the model answers with <tool_call>{"name": ..., "arguments": {...}}</tool_call>.
 */
export function toolInstructions(tools: ToolDef[]): string {
  return [
    'You can use tools. To call one, reply with ONLY a block like this and nothing else:',
    '<tool_call>{"name": "tool_name", "arguments": {"param": "value"}}</tool_call>',
    'You will then receive the result and can continue. Available tools:',
    ...tools.map((t) => `- ${t.name}: ${t.description}\n  parameters (JSON Schema): ${JSON.stringify(t.parameters)}`),
  ].join('\n');
}

export function parseTextToolCalls(text: string): { name: string; arguments: string }[] {
  const out: { name: string; arguments: string }[] = [];
  for (const m of text.matchAll(/<tool_call>\s*([\s\S]*?)\s*<\/tool_call>/g)) {
    try {
      const j = JSON.parse(m[1]!) as { name?: unknown; arguments?: unknown };
      if (typeof j.name === 'string') out.push({ name: j.name, arguments: JSON.stringify(j.arguments ?? {}) });
    } catch {
      /* not valid JSON: ignore this block */
    }
  }
  return out;
}
