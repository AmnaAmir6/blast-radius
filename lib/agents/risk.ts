import { scoreRisk } from "@/lib/tools/risk";
import { RiskNarrativeSchema, type ChangeBrief, type ImpactedSystem, type RiskAssessment } from "@/lib/types";
import { emitTool, type AgentContext } from "./context";

const SYSTEM = `You are the Risk Assessor in an IT change-impact team.
The blast-radius score was computed by a deterministic scoring tool. Do not change the number.
Explain in 2-3 sentences why the change carries this level of risk, naming the specific systems and factors.
Then give 3-5 concrete mitigations (feature flags, phased rollout, freeze windows, rollback checkpoints, comms timing...).
Return {"explanation":"...","mitigations":["..."]}`;

export async function runRisk(
  ctx: AgentContext,
  brief: ChangeBrief,
  systems: ImpactedSystem[],
): Promise<RiskAssessment> {
  const scored = scoreRisk(brief, systems, ctx.rawText);
  emitTool(
    ctx,
    "risk",
    "score_risk",
    { systems: systems.length, reversible: brief.reversible },
    `score=${scored.score} (${scored.level})\n${scored.factors.map((f) => `+${f.points} ${f.label}`).join("\n")}`,
  );

  if (!ctx.llm) return { ...scored, ...heuristicNarrative(brief, systems, scored) };

  const narrative = await ctx.llm.chatJson({
    model: "sonnet",
    system: SYSTEM,
    user: `Brief:\n${JSON.stringify(brief)}\n\nImpacted systems:\n${systems
      .map((s) => `${s.name} (${s.tier}, ${s.impact}, customerFacing=${s.customerFacing}, data=${s.dataClass})`)
      .join("\n")}\n\nScore: ${scored.score}/100 (${scored.level})\nFactors:\n${scored.factors
      .map((f) => `+${f.points} ${f.label}`)
      .join("\n")}`,
    schema: RiskNarrativeSchema,
    maxTokens: 700,
  });
  return { ...scored, ...narrative };
}

function heuristicNarrative(
  brief: ChangeBrief,
  systems: ImpactedSystem[],
  scored: ReturnType<typeof scoreRisk>,
) {
  const critical = systems.filter((s) => s.tier === "critical").map((s) => s.name);
  const top = scored.factors.slice().sort((a, b) => b.points - a.points).slice(0, 2).map((f) => f.label.toLowerCase());
  const mitigations = [
    brief.reversible
      ? "Keep a tested rollback checkpoint until the change has been stable for one week."
      : "Hold a go/no-go review before the point of no return and take full backups first.",
    "Roll out in phases behind a feature flag, starting with internal or low-traffic users.",
    "Announce a change freeze on dependent systems during the cutover window.",
  ];
  if (systems.some((s) => s.customerFacing))
    mitigations.push("Brief customer support with macros and publish a customer notice in advance.");
  if (/month[- ]end|close/i.test(brief.timeline + brief.summary.join(" ")))
    mitigations.push("Move the cutover outside the finance close week.");
  return {
    explanation: `Blast radius is ${scored.level} (${scored.score}/100), driven mainly by ${top.join(" and ") || "a small footprint"}.${
      critical.length ? ` Critical systems in scope: ${critical.slice(0, 4).join(", ")}.` : ""
    }`,
    mitigations,
  };
}
