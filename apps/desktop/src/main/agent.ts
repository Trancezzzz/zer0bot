import type { WebContents } from 'electron';
import type { ContentPart, ToolDef, UnifiedChatRequest, UnifiedChunk } from '@zer0bot/core';
import { parseTextToolCalls, type Tool } from '@zer0bot/tools';
import type { BotService } from './bot-service';
import { registerAbort, runStream } from './chat-stream';
import type { ProviderService } from './providers-service';
import type { ToolHost } from './tool-host';

export type ApprovalDecision = 'allow' | 'always' | 'deny';

/** Pending "Allow / Always allow / Deny" prompts, keyed by request id. */
const pending = new Map<string, (d: ApprovalDecision) => void>();

export function respondToApproval(requestId: string, decision: ApprovalDecision) {
  pending.get(requestId)?.(decision);
}

function askApproval(sender: WebContents, conversationId: string, tool: Tool, args: string, signal: AbortSignal): Promise<ApprovalDecision> {
  const requestId = crypto.randomUUID();
  return new Promise((resolve) => {
    const done = (d: ApprovalDecision) => {
      pending.delete(requestId);
      clearTimeout(timer);
      signal.removeEventListener('abort', onAbort);
      if (!sender.isDestroyed()) sender.send('tool:approval-done', { requestId });
      resolve(d);
    };
    const timer = setTimeout(() => done('deny'), 5 * 60_000);
    const onAbort = () => done('deny');
    signal.addEventListener('abort', onAbort, { once: true });
    pending.set(requestId, done);
    if (sender.isDestroyed()) return done('deny');
    sender.send('tool:approval', { requestId, conversationId, tool: tool.name, title: tool.title, risk: tool.risk, args });
  });
}

type Step = { assistantMessageId: string; request: UnifiedChatRequest; run: ReturnType<BotService['prepareSend']> extends Promise<infer P> ? P extends { run: infer R } ? R : never : never };

/**
 * One user turn, possibly many model steps: stream a reply; if it asks for tools, (ask for
 * approval,) run them, save the results and let the model continue, up to the step limit.
 */
export async function runAgentTurn(opts: {
  bots: BotService;
  providers: ProviderService;
  host: ToolHost;
  tools: Tool[];
  /** Native function calling, or tools described in the prompt and parsed from text. */
  native: boolean;
  first: Step & { providerId: string; modelId: string };
  conversationId: string;
  sender: WebContents;
  stepLimit: number;
  trust: (name: string) => void;
  /** Extra approval rule for this turn (e.g. local-only chats ask before external tools). */
  requireApproval?: (tool: Tool) => boolean;
}): Promise<{ text: string; error: string | null }> {
  const { bots, providers, host, tools, conversationId, sender } = opts;
  const turn = new AbortController();
  const unregister = registerAbort(conversationId, turn);
  const byName = new Map(tools.map((t) => [t.name, t]));
  const defs: ToolDef[] = tools.map(({ name, description, parameters }) => ({ name, description, parameters }));
  bots.hold(conversationId); // stay "busy" between steps so the user can't send mid-turn
  let step: Step = opts.first;
  let last: { text: string; error: string | null } | undefined;
  try {
    for (let i = 0; ; i++) {
      const streamId = crypto.randomUUID();
      const result = await step.run((onChunk: (c: UnifiedChunk) => void) =>
        runStream(providers, streamId, [{ providerId: opts.first.providerId, request: step.request }], sender, { onChunk, conversationId, messageId: step.assistantMessageId }),
      );
      last = { text: result.text, error: result.error };
      const calls = opts.native ? result.toolCalls : parseTextToolCalls(result.text, [...byName.keys()]).map((c, n) => ({ id: `text-${i}-${n}`, ...c }));
      if (!calls.length || turn.signal.aborted || result.error) break;
      if (i + 1 >= opts.stepLimit) {
        sender.send('chat:chunks', { streamId, conversationId, messageId: step.assistantMessageId, chunks: [{ type: 'notice', message: `Stopped after ${opts.stepLimit} tool steps (change the limit in Settings → Tools).` }], done: true });
        break;
      }

      const results: Extract<ContentPart, { type: 'tool_result' }>[] = [];
      const citations: { url: string; title?: string }[] = [];
      for (const call of calls) {
        const tool = byName.get(call.name);
        if (!tool) {
          results.push({ type: 'tool_result', toolCallId: call.id, name: call.name, content: `Unknown tool "${call.name}".`, isError: true });
          continue;
        }
        if (host.needsApproval(tool) || opts.requireApproval?.(tool)) {
          const decision = await askApproval(sender, conversationId, tool, call.arguments, turn.signal);
          if (decision === 'deny') {
            results.push({ type: 'tool_result', toolCallId: call.id, name: call.name, content: 'The user declined this tool call.', isError: true });
            continue;
          }
          if (decision === 'always') opts.trust(tool.name);
        }
        const r = await host.run(tool, call.arguments, turn.signal);
        results.push({ type: 'tool_result', toolCallId: call.id, name: call.name, content: r.content, isError: r.isError });
        citations.push(...(r.citations ?? []));
      }
      if (turn.signal.aborted) break;
      // Without native tool calling, results go back as text the model can read.
      const next = bots.prepareToolStep(
        conversationId,
        step.assistantMessageId,
        results,
        { providerId: opts.first.providerId, modelId: opts.first.modelId, system: step.request.system, tools: opts.native ? defs : undefined, reasoning: step.request.reasoning, temperature: step.request.temperature, maxTokens: step.request.maxTokens },
        citations,
      );
      step = next;
    }
  } finally {
    bots.release(conversationId);
    unregister();
  }
  return last ?? { text: '', error: null };
}
