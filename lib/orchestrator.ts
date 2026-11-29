import { runComms } from "./agents/comms";
import type { AgentContext } from "./agents/context";
import { runInterpreter } from "./agents/interpreter";
import { runMapper } from "./agents/mapper";
import { runPlanner, runPlannerFix } from "./agents/planner";
import { runRisk } from "./agents/risk";
import { runReview, runRules } from "./agents/verifier";
import { LlmSession, MODELS } from "./llm";
import { AGENT_META, type AgentId, type RolloutPack, type RunEvent } from "./types";

function modelLabel(agent: AgentId, live: boolean): string {
  if (!live) return "mock";
  const m = AGENT_META[agent].model;
  if (m === "rules + sonnet") return `rules + ${MODELS.sonnet}`;
  return MODELS[m];
}

export async function runPipeline(
  rawText: string,
  emit: (e: RunEvent) => void,
  live: boolean,
): Promise<RolloutPack> {
  const started = Date.now();
  const llm = live ? new LlmSession((message) => emit({ type: "status", message })) : null;
  const ctx: AgentContext = { llm, emit, rawText };
  emit({ type: "run_start", mode: live ? "live" : "mock", input: rawText });

  /**
   * Runs one agent with timing and events. If a live model call fails (gateway error,
   * call cap, bad JSON), the agent's deterministic fallback finishes the step so the run
   * never dies mid-way during judging.
   */
  async function step<T>(
    agent: AgentId,
    input: string,
    fn: (c: AgentContext) => Promise<T>,
    summarize: (r: T) => string,
  ): Promise<T> {
    const t0 = Date.now();
    const scoped = llm?.scoped() ?? null;
    emit({ type: "agent_start", agent, model: modelLabel(agent, live), input });
    let result: T;
    let fallback = false;
    try {
      result = await fn({ ...ctx, llm: scoped });
    } catch (err) {
      if (!llm) throw err;
      fallback = true;
      emit({
        type: "agent_note",
        agent,
        message: `Live call failed (${err instanceof Error ? err.message.slice(0, 120) : "error"}). Finished with deterministic fallback.`,
      });
      result = await fn({ ...ctx, llm: null });
    }
    emit({
      type: "agent_done",
      agent,
      summary: summarize(result),
      ms: Date.now() - t0,
      llmCalls: scoped?.own ?? 0,
      fallback,
    });
    return result;
  }

  const brief = await step("interpreter", rawText.slice(0, 160), runInterpreter, (b) =>
    `${b.changeType.replace(/_/g, " ")} · ${b.keywords.length} search terms · ${b.reversible ? "reversible" : "irreversible"}`,
  );
  emit({ type: "handoff", from: "interpreter", to: "mapper", note: `Search terms: ${brief.keywords.join(", ")}` });

  const mapped = await step("mapper", brief.keywords.join(", "), (c) => runMapper(c, brief), (m) => {
    const direct = m.systems.filter((s) => s.impact === "direct").length;
    return `${direct} direct · ${m.systems.length - direct} downstream systems`;
  });
  const systems = mapped.systems;
  emit({ type: "handoff", from: "mapper", to: "planner", note: `${systems.length} impacted systems` });
  emit({ type: "handoff", from: "mapper", to: "risk", note: "Runs in parallel with the Task Planner" });

  const [initialTasks, risk] = await Promise.all([
    step("planner", `${brief.changeType} · ${systems.length} systems`, (c) => runPlanner(c, brief, systems), (t) =>
      `${t.length} tasks · ${t.filter((x) => x.priority === "P1").length} P1`,
    ),
    step("risk", `${systems.length} systems · reversible=${brief.reversible}`, (c) => runRisk(c, brief, systems), (r) =>
      `Blast radius ${r.score}/100 (${r.level})`,
    ),
  ]);
  emit({ type: "handoff", from: "planner", to: "comms", note: `${initialTasks.length} tasks` });
  emit({ type: "handoff", from: "risk", to: "comms", note: `Risk ${risk.level}` });

  const comms = await step("comms", `risk=${risk.level} · ${initialTasks.length} tasks`, (c) =>
    runComms(c, brief, systems, risk, initialTasks), (c) =>
    `Manager email, engineer Slack${c.customerNotice ? ", customer notice" : ""}`,
  );
  emit({ type: "handoff", from: "comms", to: "verifier", note: "Full pack ready for checks" });

  let tasks = initialTasks;
  let loopedBack = false;
  let tasksAdded = 0;

  const verification = await step("verifier", `${tasks.length} tasks · ${systems.length} systems`, async (c) => {
    let rules = runRules(brief, systems, tasks, risk, comms, mapped.droppedIds);
    if (rules.issues.length && !loopedBack) {
      loopedBack = true;
      emit({ type: "verifier_loop", issues: rules.issues.map((i) => i.message) });
      emit({ type: "handoff", from: "verifier", to: "planner", note: `${rules.issues.length} gap(s) sent back` });
      const t0 = Date.now();
      const plannerLlm = c.llm ? llm!.scoped() : null;
      emit({ type: "agent_start", agent: "planner", model: modelLabel("planner", Boolean(plannerLlm)), input: "Fix verifier gaps" });
      let added;
      let fallback = false;
      try {
        added = await runPlannerFix({ ...c, llm: plannerLlm }, rules.issues, tasks, systems);
      } catch {
        fallback = Boolean(plannerLlm);
        added = await runPlannerFix({ ...c, llm: null }, rules.issues, tasks, systems);
      }
      tasks = [...tasks, ...added];
      tasksAdded = added.length;
      emit({ type: "agent_done", agent: "planner", summary: `Added ${added.length} task(s) for verifier gaps`, ms: Date.now() - t0, llmCalls: plannerLlm?.own ?? 0, fallback });
      emit({ type: "handoff", from: "planner", to: "verifier", note: "Re-check" });
      rules = runRules(brief, systems, tasks, risk, comms, mapped.droppedIds);
    }
    const review = await runReview(c, brief, systems, tasks, risk, rules.checks);
    return {
      passed: rules.checks.every((x) => x.passed),
      checks: rules.checks,
      loopedBack,
      tasksAdded,
      confidence: Math.round(review.confidence),
      reviewNotes: review.notes,
    };
  }, (v) => `${v.checks.filter((x) => x.passed).length}/${v.checks.length} checks pass · confidence ${v.confidence}%${v.loopedBack ? " · looped back once" : ""}`);

  const pack: RolloutPack = {
    brief,
    impact: systems,
    tasks,
    risk,
    comms,
    verification,
    stats: { llmCalls: llm?.calls ?? 0, durationMs: Date.now() - started, mode: live ? "live" : "mock" },
  };
  emit({ type: "final", pack });
  return pack;
}
