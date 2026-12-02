import type { ToolDef } from '@zer0bot/core';

/**
 * none     – local and read-only (calculator, reading files you granted): runs without asking.
 * external – sends data to a third-party service (web search, fetching a URL): asks first.
 * execute  – runs code or changes something (code runner, MCP tools): asks first.
 */
export type ToolRisk = 'none' | 'external' | 'execute';

/** Where the user is (Settings → General), so "the weather" and "what time is it" mean theirs. */
export interface UserPlace {
  name: string;
  latitude: number;
  longitude: number;
  timezone: string;
  units?: 'metric' | 'imperial';
  /** Detected from the internet connection (kept up to date) rather than typed by the user. */
  auto?: boolean;
}

export interface ToolContext {
  signal: AbortSignal;
  fetch?: typeof fetch;
  user?: UserPlace | null;
  /** Text of a downloaded document (PDF and other files read_url can't parse itself). */
  extract?: (name: string, data: Uint8Array) => Promise<string>;
}

export interface ToolResult {
  content: string;
  isError?: boolean;
  /** Sources the tool consulted, shown as citation cards under the answer. */
  citations?: { url: string; title?: string }[];
}

export interface Tool<A = Record<string, unknown>> extends ToolDef {
  risk: ToolRisk;
  /** Short human label for approval prompts and tool cards. */
  title: string;
  run(args: A, ctx: ToolContext): Promise<ToolResult>;
}

/** Tool names must satisfy every provider: letters, digits, _ and -, 1–64 chars. */
export const safeToolName = (s: string) => s.replace(/[^a-zA-Z0-9_-]/g, '_').slice(0, 64);
