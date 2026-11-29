import type { LlmSession } from "@/lib/llm";
import type { AgentId, RunEvent } from "@/lib/types";

export interface AgentContext {
  /** null in mock mode: agents use their deterministic fallback. */
  llm: LlmSession | null;
  emit: (event: RunEvent) => void;
  rawText: string;
}

export function emitTool(
  ctx: AgentContext,
  agent: AgentId,
  tool: string,
  args: Record<string, unknown>,
  result: string,
) {
  ctx.emit({ type: "tool_call", agent, tool, args, result });
}
