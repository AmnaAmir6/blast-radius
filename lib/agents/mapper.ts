import type { ToolCall } from "@/lib/llm";
import { catalogTools, describe, getDependents, getSystem, searchCatalog } from "@/lib/tools/catalog";
import { MapperOutputSchema, type ChangeBrief, type ImpactedSystem } from "@/lib/types";
import { emitTool, type AgentContext } from "./context";

const MAX_TOOL_CALLS = 10;

const PLAN_SYSTEM = `You are the Impact Mapper. You find which systems in the company service catalog are affected by a change.
You get exactly ONE tool round: issue every search_catalog and get_dependents call you need now, all in parallel (max ${MAX_TOOL_CALLS}).
Search for each capability in the brief, and call get_dependents for systems you expect to be directly changed.`;

const FINAL_SYSTEM = `You are the Impact Mapper. Using ONLY the tool results provided, list the impacted systems.
- impact "direct": the system itself is changed or must be modified
- impact "downstream": the system depends on a directly changed system and needs testing or coordination
- reason: one sentence tied to the change
Only use system ids that appear in the tool results. Omit systems that are clearly unrelated.
Return {"systems":[{"id":"...","impact":"direct|downstream","reason":"..."}]}`;

export interface MapperResult {
  systems: ImpactedSystem[];
  droppedIds: string[];
}

function runTool(call: ToolCall): { args: Record<string, unknown>; result: string; ids: string[] } {
  if (call.name === "search_catalog") {
    const query = String(call.args.query ?? "");
    const hits = searchCatalog(query);
    return {
      args: { query },
      result: hits.length ? hits.map(describe).join("\n") : "No matching systems.",
      ids: hits.map((h) => h.id),
    };
  }
  if (call.name === "get_dependents") {
    const id = String(call.args.system_id ?? "");
    if (!getSystem(id)) return { args: { system_id: id }, result: `Unknown system id "${id}".`, ids: [] };
    const deps = getDependents(id);
    return {
      args: { system_id: id },
      result: deps.length
        ? deps.map((d) => `${describe(d.system)} | hops=${d.hops}`).join("\n")
        : "No dependents.",
      ids: deps.map((d) => d.system.id),
    };
  }
  return { args: call.args, result: `Unknown tool ${call.name}`, ids: [] };
}

export async function runMapper(ctx: AgentContext, brief: ChangeBrief): Promise<MapperResult> {
  if (!ctx.llm) return heuristicMap(ctx, brief);

  const plan = await ctx.llm.chat({
    model: "sonnet",
    system: PLAN_SYSTEM,
    user: `Change brief:\n${JSON.stringify(brief, null, 2)}`,
    tools: catalogTools,
    maxTokens: 600,
  });

  let calls = plan.toolCalls.slice(0, MAX_TOOL_CALLS);
  if (!calls.length) {
    ctx.emit({ type: "agent_note", agent: "mapper", message: "Model returned no tool calls; searching brief keywords instead." });
    calls = brief.keywords.slice(0, 6).map((k) => ({ name: "search_catalog", args: { query: k } }));
  }

  const transcript: string[] = [];
  const seenIds = new Set<string>();
  for (const call of calls) {
    const out = runTool(call);
    out.ids.forEach((id) => seenIds.add(id));
    emitTool(ctx, "mapper", call.name, out.args, out.result);
    transcript.push(`### ${call.name}(${JSON.stringify(out.args)})\n${out.result}`);
  }

  const final = await ctx.llm.chatJson({
    model: "sonnet",
    system: FINAL_SYSTEM,
    user: `Change brief:\n${JSON.stringify(brief)}\n\nTool results:\n${transcript.join("\n\n")}`,
    schema: MapperOutputSchema,
    maxTokens: 1200,
  });

  const droppedIds: string[] = [];
  const systems: ImpactedSystem[] = [];
  for (const s of final.systems) {
    const sys = getSystem(s.id);
    if (!sys || !seenIds.has(s.id)) {
      droppedIds.push(s.id);
      continue;
    }
    if (systems.some((x) => x.id === s.id)) continue;
    systems.push({ ...pick(sys), impact: s.impact, reason: s.reason });
  }
  if (droppedIds.length)
    ctx.emit({ type: "agent_note", agent: "mapper", message: `Guard removed ids not returned by any tool: ${droppedIds.join(", ")}` });
  return { systems: sortImpact(systems), droppedIds };
}

function heuristicMap(ctx: AgentContext, brief: ChangeBrief): MapperResult {
  const direct = new Map<string, string>();
  for (const k of brief.keywords.slice(0, 6)) {
    const hits = searchCatalog(k).slice(0, 2);
    emitTool(ctx, "mapper", "search_catalog", { query: k }, hits.length ? hits.map(describe).join("\n") : "No matching systems.");
    for (const h of hits) if (!direct.has(h.id)) direct.set(h.id, `Matches "${k}" in the change request.`);
  }
  const systems: ImpactedSystem[] = [...direct.entries()].map(([id, reason]) => ({
    ...pick(getSystem(id)!),
    impact: "direct",
    reason,
  }));
  for (const id of [...direct.keys()].slice(0, 3)) {
    const deps = getDependents(id, 1);
    emitTool(ctx, "mapper", "get_dependents", { system_id: id }, deps.length ? deps.map((d) => describe(d.system)).join("\n") : "No dependents.");
    for (const d of deps)
      if (!systems.some((s) => s.id === d.system.id))
        systems.push({ ...pick(d.system), impact: "downstream", reason: `Depends on ${getSystem(id)!.name}.` });
  }
  return { systems: sortImpact(systems), droppedIds: [] };
}

function pick(s: NonNullable<ReturnType<typeof getSystem>>) {
  return {
    id: s.id,
    name: s.name,
    team: s.team,
    tier: s.tier,
    customerFacing: s.customerFacing,
    dataClass: s.dataClass,
  };
}

const TIER_ORDER = { critical: 0, high: 1, medium: 2 };
function sortImpact(systems: ImpactedSystem[]) {
  return systems.sort(
    (a, b) =>
      (a.impact === b.impact ? 0 : a.impact === "direct" ? -1 : 1) || TIER_ORDER[a.tier] - TIER_ORDER[b.tier],
  );
}
