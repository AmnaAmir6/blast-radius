"use client";

import {
  ArrowDown,
  CheckCircle2,
  CircleDashed,
  FileSearch,
  ListChecks,
  Loader2,
  Megaphone,
  Network,
  RotateCcw,
  ShieldCheck,
  TriangleAlert,
  Wrench,
} from "lucide-react";
import { Badge } from "@/components/ui/badge";
import type { AgentState, RunState } from "@/lib/run-state";
import { AGENT_META, type AgentId } from "@/lib/types";
import { cn } from "@/lib/utils";

const ICONS: Record<AgentId, React.ComponentType<{ className?: string }>> = {
  interpreter: FileSearch,
  mapper: Network,
  planner: ListChecks,
  risk: TriangleAlert,
  comms: Megaphone,
  verifier: ShieldCheck,
};

function StatusIcon({ status }: { status: AgentState["status"] }) {
  if (status === "running") return <Loader2 className="size-4 animate-spin text-amber-400" />;
  if (status === "done") return <CheckCircle2 className="size-4 text-emerald-400" />;
  if (status === "fallback") return <CheckCircle2 className="size-4 text-sky-400" />;
  return <CircleDashed className="size-4 text-muted-foreground/60" />;
}

function AgentCard({ id, agent, highlight }: { id: AgentId; agent: AgentState; highlight?: boolean }) {
  const meta = AGENT_META[id];
  const Icon = ICONS[id];
  const active = agent.status !== "waiting";
  return (
    <div
      className={cn(
        "rounded-xl border bg-card/60 p-3.5 transition-all duration-300",
        agent.status === "running" && "border-amber-500/60 shadow-[0_0_0_1px_rgba(245,158,11,0.25),0_0_24px_-8px_rgba(245,158,11,0.5)]",
        agent.status === "waiting" && "opacity-55",
        highlight && "border-sky-500/50",
      )}
    >
      <div className="flex items-start gap-3">
        <div className={cn("mt-0.5 rounded-lg p-2", active ? "bg-amber-500/15 text-amber-300" : "bg-muted text-muted-foreground")}>
          <Icon className="size-4" />
        </div>
        <div className="min-w-0 flex-1">
          <div className="flex flex-wrap items-center gap-2">
            <span className="font-medium">{meta.name}</span>
            {agent.passes > 1 && (
              <Badge variant="outline" className="border-sky-500/40 text-sky-300">
                pass {agent.passes}
              </Badge>
            )}
            <span className="ml-auto flex items-center gap-2 text-xs text-muted-foreground">
              {agent.status !== "waiting" && agent.status !== "running" && (
                <span>
                  {(agent.ms / 1000).toFixed(1)}s · {agent.llmCalls} call{agent.llmCalls === 1 ? "" : "s"}
                </span>
              )}
              <StatusIcon status={agent.status} />
            </span>
          </div>
          <p className="text-xs text-muted-foreground">{meta.role}</p>
          {agent.model && (
            <p className="mt-1 font-mono text-[11px] text-muted-foreground/80">model: {agent.model}</p>
          )}
          {agent.summary && <p className="mt-2 text-sm text-foreground/90">{agent.summary}</p>}
          {agent.status === "fallback" && (
            <p className="mt-1 text-xs text-sky-300">Live call failed; deterministic fallback finished this step.</p>
          )}

          {agent.tools.length > 0 && (
            <details className="group mt-2">
              <summary className="flex cursor-pointer list-none items-center gap-1.5 text-xs text-amber-300/90 hover:text-amber-200">
                <Wrench className="size-3" />
                {agent.tools.length} tool call{agent.tools.length === 1 ? "" : "s"}
                <span className="text-muted-foreground group-open:hidden">· show</span>
              </summary>
              <div className="mt-2 space-y-2">
                {agent.tools.map((t, i) => (
                  <div key={i} className="rounded-md border border-border/60 bg-background/60 p-2">
                    <div className="font-mono text-[11px] text-amber-200">
                      {t.tool}({Object.entries(t.args).map(([k, v]) => `${k}: ${JSON.stringify(v)}`).join(", ")})
                    </div>
                    <pre className="mt-1 max-h-32 overflow-auto font-mono text-[10.5px] leading-relaxed whitespace-pre-wrap text-muted-foreground">
                      {t.result}
                    </pre>
                  </div>
                ))}
              </div>
            </details>
          )}

          {agent.notes.map((n, i) => (
            <p key={i} className="mt-1.5 text-xs text-sky-300/90">
              ⚑ {n}
            </p>
          ))}

          {agent.handoffs.length > 0 && (
            <div className="mt-2 space-y-0.5">
              {agent.handoffs.map((h, i) => (
                <p key={i} className="truncate text-[11px] text-muted-foreground" title={h.note}>
                  <span className="text-foreground/70">→ {AGENT_META[h.to].name}</span> · {h.note}
                </p>
              ))}
            </div>
          )}
        </div>
      </div>
    </div>
  );
}

function Connector() {
  return (
    <div className="flex justify-center py-1 text-muted-foreground/50">
      <ArrowDown className="size-4" />
    </div>
  );
}

export function AgentTimeline({ state }: { state: RunState }) {
  const a = state.agents;
  return (
    <div>
      <AgentCard id="interpreter" agent={a.interpreter} />
      <Connector />
      <AgentCard id="mapper" agent={a.mapper} />
      <Connector />
      <div className="relative rounded-xl border border-dashed border-border/70 p-2 pt-5">
        <span className="absolute -top-2.5 left-3 bg-card px-1.5 text-[10.5px] tracking-wider text-muted-foreground uppercase">
          parallel
        </span>
        <div className="grid gap-2">
          <AgentCard id="planner" agent={a.planner} highlight={a.planner.passes > 1} />
          <AgentCard id="risk" agent={a.risk} />
        </div>
      </div>
      <Connector />
      <AgentCard id="comms" agent={a.comms} />
      <Connector />
      {state.loopIssues.length > 0 && (
        <div className="mb-3 rounded-xl border border-sky-500/40 bg-sky-500/5 p-3">
          <div className="flex items-center gap-2 text-sm font-medium text-sky-300">
            <RotateCcw className="size-4" /> Verifier sent {state.loopIssues.length} gap{state.loopIssues.length === 1 ? "" : "s"} back to the Task Planner
          </div>
          <ul className="mt-1.5 list-disc space-y-0.5 pl-5 text-xs text-muted-foreground">
            {state.loopIssues.map((i) => (
              <li key={i}>{i}</li>
            ))}
          </ul>
        </div>
      )}
      <AgentCard id="verifier" agent={a.verifier} />
    </div>
  );
}
