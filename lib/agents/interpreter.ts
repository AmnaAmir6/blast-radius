import { SCENARIOS } from "@/lib/scenarios";
import { catalog } from "@/lib/tools/catalog";
import { ChangeBriefSchema, CHANGE_TYPES, type ChangeBrief } from "@/lib/types";
import type { AgentContext } from "./context";

const SYSTEM = `You are the Change Interpreter in an IT change-impact team.
Turn a free-text change request into a structured brief for the downstream agents.
Fields:
- title: short title (max 8 words)
- changeType: one of ${CHANGE_TYPES.join(", ")}
- summary: 3-5 crisp bullet strings describing what changes, for whom, and when
- keywords: 4-8 short search terms naming systems or capabilities touched (e.g. "oauth", "email", "reporting database", "mobile", "partner api"). These are used to search a service catalog.
- timeline: dates/windows mentioned, or "Not specified"
- reversible: false only if the text says rollback is impossible or the change is one-way
- customerImpact: true if customers, partners or end users could notice the change`;

export async function runInterpreter(ctx: AgentContext): Promise<ChangeBrief> {
  if (!ctx.llm) return heuristicBrief(ctx.rawText);
  return ctx.llm.chatJson({
    model: "haiku",
    system: SYSTEM,
    user: `Change request:\n"""${ctx.rawText}"""`,
    schema: ChangeBriefSchema,
    maxTokens: 700,
  });
}

const GENERIC_TAGS = new Set(["integration", "api", "routing", "data", "database", "vendor", "provider", "app", "index", "templates", "region"]);

export function heuristicBrief(text: string): ChangeBrief {
  const lower = text.toLowerCase();
  const changeType: ChangeBrief["changeType"] =
    /sunset|deprecat|retire|v1|api version/.test(lower)
      ? "api_deprecation"
      : /vendor|provider|contract|replace/.test(lower)
        ? "vendor_replacement"
        : /region|migrat|move|database|infrastructure|cloud/.test(lower)
          ? "infrastructure_migration"
          : /mfa|password|security|certificate|encrypt/.test(lower)
            ? "security_change"
            : "other";

  const tagHits = new Map<string, number>();
  for (const s of catalog)
    for (const t of s.tags)
      if (t.length > 2 && !GENERIC_TAGS.has(t) && new RegExp(`\\b${t}\\b`).test(lower))
        tagHits.set(t, (tagHits.get(t) ?? 0) + t.length);
  const keywords = [...tagHits.entries()]
    .sort((a, b) => b[1] - a[1])
    .map(([t]) => t)
    .slice(0, 8);

  const sentences = text
    .split(/(?<=[.!?])\s+/)
    .map((s) => s.trim())
    .filter(Boolean);
  const timeline =
    text.match(
      /\b(\d{1,2}\s+(jan|feb|mar|apr|may|jun|jul|aug|sep|oct|nov|dec)[a-z]*|next quarter|\d+[- ]hour[^.]*|saturday night|month-end[^.]*)/i,
    )?.[0] ?? "Not specified";

  const preset = SCENARIOS.find((s) => s.text.trim() === text.trim());
  const firstClause = sentences[0]?.split(/[,;:(]/)[0].split(/\s+/).slice(0, 8).join(" ");

  return {
    title: preset?.title ?? (firstClause || "Planned change"),
    changeType,
    summary: sentences.slice(0, 4),
    keywords: keywords.length ? keywords : ["api"],
    timeline,
    reversible: !/(not possible|irreversible|cannot be (rolled back|undone)|no rollback|one-way)/.test(lower),
    customerImpact: /customer|mobile|partner|email|receipt|storefront|user/.test(lower),
  };
}
