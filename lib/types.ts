import { z } from "zod";

export const AGENT_IDS = [
  "interpreter",
  "mapper",
  "planner",
  "risk",
  "comms",
  "verifier",
] as const;
export type AgentId = (typeof AGENT_IDS)[number];

export const CHANGE_TYPES = [
  "api_deprecation",
  "infrastructure_migration",
  "vendor_replacement",
  "security_change",
  "other",
] as const;
export type ChangeType = (typeof CHANGE_TYPES)[number];

export const ChangeBriefSchema = z.object({
  title: z.string(),
  changeType: z.enum(CHANGE_TYPES).catch("other"),
  summary: z.array(z.string()).min(1),
  keywords: z.array(z.string()).min(1),
  timeline: z.string().catch("Not specified"),
  reversible: z.boolean().catch(true),
  customerImpact: z.boolean().catch(false),
});
export type ChangeBrief = z.infer<typeof ChangeBriefSchema>;

export type Tier = "critical" | "high" | "medium";

export interface CatalogSystem {
  id: string;
  name: string;
  team: string;
  tier: Tier;
  customerFacing: boolean;
  dataClass: string;
  dependsOn: string[];
  tags: string[];
}

export interface ImpactedSystem {
  id: string;
  name: string;
  team: string;
  tier: Tier;
  customerFacing: boolean;
  dataClass: string;
  impact: "direct" | "downstream";
  reason: string;
}

export const MapperOutputSchema = z.object({
  systems: z.array(
    z.object({
      id: z.string(),
      impact: z.enum(["direct", "downstream"]).catch("downstream"),
      reason: z.string(),
    }),
  ),
});

export const TaskSchema = z.object({
  title: z.string(),
  systemId: z.string(),
  ownerTeam: z.string(),
  priority: z.enum(["P1", "P2", "P3"]).catch("P2"),
  phase: z.enum(["prepare", "execute", "verify"]).catch("prepare"),
});
export const TaskListSchema = z.object({ tasks: z.array(TaskSchema) });
export type Task = z.infer<typeof TaskSchema> & { id: string; addedByVerifier?: boolean };

export interface RiskFactor {
  label: string;
  points: number;
}

export interface RiskAssessment {
  score: number;
  level: "low" | "medium" | "high";
  factors: RiskFactor[];
  explanation: string;
  mitigations: string[];
}

export const RiskNarrativeSchema = z.object({
  explanation: z.string(),
  mitigations: z.array(z.string()).min(1),
});

export const CommsSchema = z.object({
  managerEmail: z.object({ subject: z.string(), body: z.string() }),
  engineerSlack: z.string(),
  customerNotice: z.string().nullable().catch(null),
});
export type Comms = z.infer<typeof CommsSchema>;

export interface VerificationCheck {
  rule: string;
  passed: boolean;
  detail: string;
}

export interface Verification {
  passed: boolean;
  checks: VerificationCheck[];
  loopedBack: boolean;
  tasksAdded: number;
  confidence: number;
  reviewNotes: string[];
}

export const ReviewSchema = z.object({
  confidence: z.number().min(0).max(100),
  notes: z.array(z.string()),
});

export type RunMode = "live" | "mock" | "cached" | "sample";

export interface RolloutPack {
  brief: ChangeBrief;
  impact: ImpactedSystem[];
  tasks: Task[];
  risk: RiskAssessment;
  comms: Comms;
  verification: Verification;
  stats: { llmCalls: number; durationMs: number; mode: RunMode };
}

export type RunEvent =
  | { type: "run_start"; mode: RunMode; input: string }
  | { type: "status"; message: string }
  | { type: "agent_start"; agent: AgentId; model: string; input: string }
  | {
      type: "tool_call";
      agent: AgentId;
      tool: string;
      args: Record<string, unknown>;
      result: string;
    }
  | { type: "agent_note"; agent: AgentId; message: string }
  | {
      type: "agent_done";
      agent: AgentId;
      summary: string;
      ms: number;
      llmCalls: number;
      fallback?: boolean;
    }
  | { type: "handoff"; from: AgentId; to: AgentId; note: string }
  | { type: "verifier_loop"; issues: string[] }
  | { type: "final"; pack: RolloutPack }
  | { type: "error"; message: string; retryable: boolean };

export const AGENT_META: Record<
  AgentId,
  { name: string; role: string; model: "sonnet" | "haiku" | "rules + sonnet" }
> = {
  interpreter: {
    name: "Change Interpreter",
    role: "Turns the change request into a structured brief",
    model: "haiku",
  },
  mapper: {
    name: "Impact Mapper",
    role: "Searches the service catalog and dependency graph",
    model: "sonnet",
  },
  planner: {
    name: "Task Planner",
    role: "Builds work items from templates and impacted systems",
    model: "haiku",
  },
  risk: {
    name: "Risk Assessor",
    role: "Scores the blast radius and proposes mitigations",
    model: "sonnet",
  },
  comms: {
    name: "Comms Writer",
    role: "Drafts manager, engineer and customer messages",
    model: "haiku",
  },
  verifier: {
    name: "Verifier",
    role: "Checks coverage and sends gaps back to the planner",
    model: "rules + sonnet",
  },
};
