import type { ChangeBrief, ImpactedSystem, RiskFactor } from "@/lib/types";

const TIMING_PATTERNS: [RegExp, string][] = [
  [/month[- ]end|quarter[- ]end|year[- ]end|close/i, "Overlaps a financial close period"],
  [/downtime|read[- ]only|outage|maintenance window/i, "Requires a downtime or read-only window"],
  [/weekend|saturday|sunday|night/i, "Out-of-hours cutover"],
];

/** Deterministic blast-radius score so the number is reproducible; the LLM only explains it. */
export function scoreRisk(
  brief: ChangeBrief,
  systems: ImpactedSystem[],
  rawText: string,
): { score: number; level: "low" | "medium" | "high"; factors: RiskFactor[] } {
  const factors: RiskFactor[] = [];
  const critical = systems.filter((s) => s.tier === "critical");
  const customer = systems.filter((s) => s.customerFacing);
  const sensitive = systems.filter((s) => ["PII", "PCI"].includes(s.dataClass));
  const teams = new Set(systems.map((s) => s.team));

  if (critical.length) factors.push({ label: `${critical.length} critical-tier system(s) affected`, points: Math.min(25, critical.length * 7) });
  if (customer.length) factors.push({ label: `${customer.length} customer-facing system(s)`, points: Math.min(20, customer.length * 4) });
  if (sensitive.length) factors.push({ label: `Touches PII/PCI data in ${sensitive.length} system(s)`, points: Math.min(15, sensitive.length * 3) });
  if (teams.size > 2) factors.push({ label: `Coordination across ${teams.size} teams`, points: Math.min(10, teams.size * 2) });
  if (!brief.reversible) factors.push({ label: "Change is not reversible", points: 20 });
  for (const [re, label] of TIMING_PATTERNS) if (re.test(rawText)) factors.push({ label, points: 5 });

  const score = Math.min(100, factors.reduce((a, f) => a + f.points, 0));
  const level = score >= 60 ? "high" : score >= 30 ? "medium" : "low";
  return { score, level, factors };
}
