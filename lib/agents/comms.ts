import { CommsSchema, type ChangeBrief, type Comms, type ImpactedSystem, type RiskAssessment, type Task } from "@/lib/types";
import type { AgentContext } from "./context";

const SYSTEM = `You are the Comms Writer in an IT change-impact team.
Draft three messages from the brief, impacted systems, risk and tasks:
1. managerEmail: {subject, body} for engineering managers. 120-180 words: what changes, when, risk level, what their team must do, asks.
2. engineerSlack: a Slack post for engineers (max 90 words, short bullets allowed, include the key date and owner teams).
3. customerNotice: a plain-language notice for customers/partners (max 70 words), or null if no customer-facing system is affected.
The company is the fictional "Northwind Retail". Do not invent dates that are not in the brief.
Return {"managerEmail":{"subject","body"},"engineerSlack":"...","customerNotice":"..." | null}`;

export async function runComms(
  ctx: AgentContext,
  brief: ChangeBrief,
  systems: ImpactedSystem[],
  risk: RiskAssessment,
  tasks: Task[],
): Promise<Comms> {
  const customerFacing = systems.some((s) => s.customerFacing);
  if (!ctx.llm) return heuristicComms(brief, systems, risk, customerFacing);

  const out = await ctx.llm.chatJson({
    model: "haiku",
    system: SYSTEM,
    user: `Brief:\n${JSON.stringify(brief)}\n\nImpacted systems: ${systems
      .map((s) => `${s.name} [${s.team}]${s.customerFacing ? " (customer-facing)" : ""}`)
      .join("; ")}\n\nRisk: ${risk.level} (${risk.score}/100). ${risk.explanation}\n\nP1 tasks:\n${tasks
      .filter((t) => t.priority === "P1")
      .map((t) => `- ${t.title} (${t.ownerTeam})`)
      .join("\n")}`,
    schema: CommsSchema,
    maxTokens: 1000,
  });
  return { ...out, customerNotice: customerFacing ? out.customerNotice : null };
}

function heuristicComms(
  brief: ChangeBrief,
  systems: ImpactedSystem[],
  risk: RiskAssessment,
  customerFacing: boolean,
): Comms {
  const teams = [...new Set(systems.map((s) => s.team))];
  return {
    managerEmail: {
      subject: `[Action needed] ${brief.title}: ${risk.level} risk change`,
      body: `Hi all,\n\n${brief.summary.join(" ")}\n\nTimeline: ${brief.timeline}.\nRisk: ${risk.level.toUpperCase()} (${risk.score}/100). ${risk.explanation}\n\nTeams involved: ${teams.join(", ")}.\n\nPlease confirm an owner for your team's tasks in the rollout plan and flag any conflicts with the timeline by end of week.\n\nThanks,\nChange Management`,
    },
    engineerSlack: `:rotating_light: *${brief.title}*\n• When: ${brief.timeline}\n• Risk: ${risk.level} (${risk.score}/100)\n• Teams: ${teams.slice(0, 5).join(", ")}\n• Rollback: ${brief.reversible ? "available" : "NOT possible after cutover"}\nCheck your team's tasks in the rollout pack and raise blockers in #change-control.`,
    customerNotice: customerFacing
      ? `We're making an improvement to our services (${brief.title.toLowerCase()}). ${brief.timeline !== "Not specified" ? `Timing: ${brief.timeline}. ` : ""}Most customers won't need to do anything. If action is needed, we'll contact you directly in advance.`
      : null,
  };
}
