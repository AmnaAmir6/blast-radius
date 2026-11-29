import {
  ReviewSchema,
  type ChangeBrief,
  type Comms,
  type ImpactedSystem,
  type RiskAssessment,
  type Task,
  type VerificationCheck,
} from "@/lib/types";
import type { TaskHint } from "./planner";
import { emitTool, type AgentContext } from "./context";

export interface RuleResult {
  checks: VerificationCheck[];
  issues: { message: string; hint: TaskHint }[];
}

const has = (tasks: Task[], re: RegExp) => tasks.some((t) => re.test(t.title));

/** Deterministic coverage rules: free to run, and the reason the Verifier can loop work back. */
export function runRules(
  brief: ChangeBrief,
  systems: ImpactedSystem[],
  tasks: Task[],
  risk: RiskAssessment,
  comms: Comms,
  droppedIds: string[],
): RuleResult {
  const checks: VerificationCheck[] = [];
  const issues: RuleResult["issues"] = [];

  const mustCover = systems.filter((s) => s.impact === "direct" || s.tier === "critical");
  const uncovered = mustCover.filter((s) => !tasks.some((t) => t.systemId === s.id));
  checks.push({
    rule: "Every directly impacted or critical system has a task",
    passed: uncovered.length === 0,
    detail: uncovered.length
      ? `Missing: ${uncovered.map((s) => s.name).join(", ")}`
      : `${mustCover.length} system(s) covered`,
  });
  for (const s of uncovered)
    issues.push({
      message: `No task covers ${s.name} (${s.id}, ${s.tier}, ${s.impact}).`,
      hint: {
        title: `Plan, implement and validate the change for ${s.name}`,
        systemId: s.id,
        ownerTeam: s.team,
        priority: s.tier === "critical" ? "P1" : "P2",
        phase: "prepare",
      },
    });

  if (brief.reversible) {
    const ok = has(tasks, /roll ?back|fallback|revert/i);
    checks.push({ rule: "Reversible change has a rollback step", passed: ok, detail: ok ? "Rollback task present" : "No rollback task" });
    if (!ok)
      issues.push({
        message: "The change is reversible but no task defines the rollback procedure.",
        hint: { title: "Document and rehearse the rollback procedure", systemId: "all", ownerTeam: "Change Owner", priority: "P1", phase: "prepare" },
      });
  } else {
    const ok = has(tasks, /go\/no-go|go-no-go|point of no return|sign-off|backup/i);
    checks.push({ rule: "Irreversible change has a go/no-go gate", passed: ok, detail: ok ? "Go/no-go gate present" : "No go/no-go or backup task" });
    if (!ok)
      issues.push({
        message: "The change cannot be rolled back but there is no go/no-go gate or backup task before the point of no return.",
        hint: { title: "Hold a go/no-go review with backups confirmed before the point of no return", systemId: "all", ownerTeam: "Change Owner", priority: "P1", phase: "execute" },
      });
  }

  if (risk.level === "high") {
    const ok = has(tasks, /freeze|maintenance window|change window/i);
    checks.push({ rule: "High-risk change has a freeze/maintenance window", passed: ok, detail: ok ? "Freeze window planned" : "No freeze window task" });
    if (!ok)
      issues.push({
        message: "Risk is high but no change freeze or maintenance window is planned for dependent systems.",
        hint: { title: "Announce a change freeze on dependent systems during the cutover", systemId: "all", ownerTeam: "Change Owner", priority: "P1", phase: "prepare" },
      });
  }

  const customerFacing = systems.some((s) => s.customerFacing);
  checks.push({
    rule: "Customer-facing impact has a customer notice",
    passed: !customerFacing || Boolean(comms.customerNotice),
    detail: customerFacing ? (comms.customerNotice ? "Customer notice drafted" : "Customer notice missing") : "No customer-facing systems",
  });

  checks.push({
    rule: "All cited systems exist in the service catalog",
    passed: true,
    detail: droppedIds.length
      ? `Guard blocked ${droppedIds.length} unknown id(s): ${droppedIds.join(", ")}`
      : `${systems.length} system(s) verified against catalog`,
  });

  return { checks, issues };
}

const REVIEW_SYSTEM = `You are the Verifier, the last check before a rollout pack is handed to humans.
The deterministic coverage rules already ran. Review the pack for anything a senior change manager would still flag (sequencing problems, missing owners, unrealistic timing, comms gaps).
Return {"confidence": 0-100, "notes": ["max 4 short, specific notes"]}`;

export async function runReview(
  ctx: AgentContext,
  brief: ChangeBrief,
  systems: ImpactedSystem[],
  tasks: Task[],
  risk: RiskAssessment,
  checks: VerificationCheck[],
): Promise<{ confidence: number; notes: string[] }> {
  const passed = checks.filter((c) => c.passed).length;
  emitTool(ctx, "verifier", "check_coverage", { rules: checks.length }, checks.map((c) => `${c.passed ? "PASS" : "FAIL"} ${c.rule}: ${c.detail}`).join("\n"));

  if (!ctx.llm) {
    const notes = [
      `${tasks.length} tasks across ${new Set(tasks.map((t) => t.ownerTeam)).size} owner teams.`,
      risk.level === "high" ? "High blast radius: get sign-off from every owner team before scheduling." : "Risk is manageable with the planned mitigations.",
    ];
    if (!brief.reversible) notes.push("No rollback after cutover: rehearse the cutover in staging first.");
    return { confidence: Math.round(60 + (passed / checks.length) * 35), notes };
  }

  return ctx.llm.chatJson({
    model: "sonnet",
    system: REVIEW_SYSTEM,
    user: `Brief:\n${JSON.stringify(brief)}\n\nSystems: ${systems.map((s) => `${s.id}(${s.impact})`).join(", ")}\n\nRisk: ${risk.level} ${risk.score}/100\n\nTasks:\n${tasks
      .map((t) => `${t.id} [${t.phase}/${t.priority}] ${t.title} (${t.ownerTeam})`)
      .join("\n")}\n\nRule checks:\n${checks.map((c) => `${c.passed ? "PASS" : "FAIL"} ${c.rule}`).join("\n")}`,
    schema: ReviewSchema,
    maxTokens: 500,
  });
}
