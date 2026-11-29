import { getTaskTemplate } from "@/lib/tools/templates";
import { TaskListSchema, type ChangeBrief, type ImpactedSystem, type Task } from "@/lib/types";
import { emitTool, type AgentContext } from "./context";

const SYSTEM = `You are the Task Planner in an IT change-impact team.
Produce 8-14 concrete work items for the change. Use the template steps as a starting point, but make tasks specific to the impacted systems.
Rules:
- systemId must be one of the impacted system ids, or "all" for cross-cutting work
- ownerTeam must be the owning team of that system, or "Change Owner" for cross-cutting work
- priority: P1 (blocking / critical systems), P2, P3
- phase: prepare, execute or verify
Return {"tasks":[{"title","systemId","ownerTeam","priority","phase"}]}`;

const FIX_SYSTEM = `You are the Task Planner. The Verifier found gaps in your plan.
Add ONLY the missing tasks needed to resolve each issue (max 6). Same field rules as before.
Return {"tasks":[...]}`;

export interface TaskHint {
  title: string;
  systemId: string;
  ownerTeam: string;
  priority: Task["priority"];
  phase: Task["phase"];
}

export async function runPlanner(
  ctx: AgentContext,
  brief: ChangeBrief,
  systems: ImpactedSystem[],
): Promise<Task[]> {
  const template = getTaskTemplate(brief.changeType);
  emitTool(ctx, "planner", "get_task_template", { changeType: brief.changeType }, template.map((t, i) => `${i + 1}. ${t}`).join("\n"));

  if (!ctx.llm) return finalize(heuristicTasks(brief, systems, template), systems);

  const out = await ctx.llm.chatJson({
    model: "haiku",
    system: SYSTEM,
    user: `Brief:\n${JSON.stringify(brief)}\n\nImpacted systems:\n${systems
      .map((s) => `${s.id} | ${s.name} | team=${s.team} | tier=${s.tier} | ${s.impact}`)
      .join("\n")}\n\nTemplate steps for ${brief.changeType}:\n${template.map((t) => `- ${t}`).join("\n")}`,
    schema: TaskListSchema,
    maxTokens: 1500,
  });
  return finalize(out.tasks, systems);
}

export async function runPlannerFix(
  ctx: AgentContext,
  issues: { message: string; hint: TaskHint }[],
  existing: Task[],
  systems: ImpactedSystem[],
): Promise<Task[]> {
  let added: Omit<Task, "id">[];
  if (!ctx.llm) {
    added = issues.map((i) => i.hint);
  } else {
    const out = await ctx.llm.chatJson({
      model: "haiku",
      system: FIX_SYSTEM,
      user: `Verifier issues:\n${issues.map((i) => `- ${i.message}`).join("\n")}\n\nImpacted systems:\n${systems
        .map((s) => `${s.id} | team=${s.team}`)
        .join("\n")}\n\nExisting tasks:\n${existing.map((t) => `- [${t.systemId}] ${t.title}`).join("\n")}`,
      schema: TaskListSchema,
      maxTokens: 800,
    });
    added = out.tasks;
  }
  return finalize(added, systems, existing.length).map((t) => ({ ...t, addedByVerifier: true }));
}

function finalize(tasks: Omit<Task, "id">[], systems: ImpactedSystem[], offset = 0): Task[] {
  const ids = new Set(systems.map((s) => s.id));
  return tasks.map((t, i) => {
    const sys = systems.find((s) => s.id === t.systemId);
    return {
      ...t,
      id: `T${offset + i + 1}`,
      systemId: ids.has(t.systemId) ? t.systemId : "all",
      ownerTeam: sys ? sys.team : t.ownerTeam || "Change Owner",
    };
  });
}

function heuristicTasks(brief: ChangeBrief, systems: ImpactedSystem[], template: string[]): Omit<Task, "id">[] {
  const phaseOf = (s: string): Task["phase"] =>
    /execute|cutover|shift|disable|enforce|migrate each|roll out|implement/i.test(s)
      ? "execute"
      : /monitor|validate|verify|check|audit|decommission|remove|terminate/i.test(s)
        ? "verify"
        : "prepare";
  const tasks: Omit<Task, "id">[] = template.slice(0, 6).map((step, i) => ({
    title: step,
    systemId: "all",
    ownerTeam: "Change Owner",
    priority: i < 2 ? "P1" : "P2",
    phase: phaseOf(step),
  }));
  for (const s of systems.filter((x) => x.impact === "direct" && x.tier !== "medium")) {
    tasks.push({
      title: `Update and validate ${s.name} for: ${brief.title}`,
      systemId: s.id,
      ownerTeam: s.team,
      priority: s.tier === "critical" ? "P1" : "P2",
      phase: "execute",
    });
  }
  for (const s of systems.filter((x) => x.impact === "downstream").slice(0, 4)) {
    tasks.push({
      title: `Regression-test ${s.name} against the changed dependency`,
      systemId: s.id,
      ownerTeam: s.team,
      priority: "P3",
      phase: "verify",
    });
  }
  return tasks;
}
