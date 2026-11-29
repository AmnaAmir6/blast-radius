import { AGENT_IDS, type AgentId, type RolloutPack, type RunEvent, type RunMode } from "./types";

export type AgentStatus = "waiting" | "running" | "done" | "fallback";

export interface AgentState {
  status: AgentStatus;
  model: string;
  input: string;
  tools: { tool: string; args: Record<string, unknown>; result: string }[];
  notes: string[];
  summary: string;
  ms: number;
  llmCalls: number;
  passes: number;
  handoffs: { to: AgentId; note: string }[];
}

export interface RunState {
  phase: "idle" | "running" | "done" | "error";
  mode: RunMode | null;
  agents: Record<AgentId, AgentState>;
  loopIssues: string[];
  status: string | null;
  pack: RolloutPack | null;
  error: string | null;
}

const emptyAgent = (): AgentState => ({
  status: "waiting",
  model: "",
  input: "",
  tools: [],
  notes: [],
  summary: "",
  ms: 0,
  llmCalls: 0,
  passes: 0,
  handoffs: [],
});

export function initialRunState(): RunState {
  return {
    phase: "idle",
    mode: null,
    agents: Object.fromEntries(AGENT_IDS.map((id) => [id, emptyAgent()])) as Record<AgentId, AgentState>,
    loopIssues: [],
    status: null,
    pack: null,
    error: null,
  };
}

export type RunAction = { type: "reset" } | { type: "start" } | { type: "event"; event: RunEvent } | { type: "fail"; message: string };

export function runReducer(state: RunState, action: RunAction): RunState {
  if (action.type === "reset") return initialRunState();
  if (action.type === "start") return { ...initialRunState(), phase: "running" };
  if (action.type === "fail") return { ...state, phase: "error", error: action.message, status: null };

  const e = action.event;
  const patch = (id: AgentId, fn: (a: AgentState) => Partial<AgentState>): RunState => ({
    ...state,
    agents: { ...state.agents, [id]: { ...state.agents[id], ...fn(state.agents[id]) } },
  });

  switch (e.type) {
    case "run_start":
      return { ...state, mode: e.mode, status: null };
    case "status":
      return { ...state, status: e.message };
    case "agent_start":
      return { ...patch(e.agent, (a) => ({ status: "running", model: e.model, input: e.input, passes: a.passes + 1 })), status: null };
    case "tool_call":
      return patch(e.agent, (a) => ({ tools: [...a.tools, { tool: e.tool, args: e.args, result: e.result }] }));
    case "agent_note":
      return patch(e.agent, (a) => ({ notes: [...a.notes, e.message] }));
    case "agent_done":
      return patch(e.agent, (a) => ({
        status: e.fallback ? "fallback" : "done",
        summary: e.summary,
        ms: a.ms + e.ms,
        llmCalls: a.llmCalls + e.llmCalls,
      }));
    case "handoff":
      return patch(e.from, (a) => ({ handoffs: [...a.handoffs, { to: e.to, note: e.note }] }));
    case "verifier_loop":
      return { ...state, loopIssues: e.issues };
    case "final":
      return { ...state, phase: "done", pack: e.pack, status: null };
    case "error":
      return { ...state, phase: "error", error: e.message, status: null };
  }
}
