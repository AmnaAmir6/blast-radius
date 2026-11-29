"use client";

import { History, Loader2, Play, RotateCcw, Sparkles } from "lucide-react";
import { useReducer, useRef, useState } from "react";
import { AgentTimeline } from "@/components/agent-timeline";
import { RolloutPack } from "@/components/rollout-pack";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Textarea } from "@/components/ui/textarea";
import { initialRunState, runReducer, type RunState } from "@/lib/run-state";
import type { Scenario } from "@/lib/scenarios";
import { AGENT_META, AGENT_IDS, type RunEvent } from "@/lib/types";
import { cn } from "@/lib/utils";

const MAX_CHARS = 3000;

export function ChangeImpactApp({ scenarios, modeBadge }: { scenarios: Scenario[]; modeBadge: React.ReactNode }) {
  const [selected, setSelected] = useState<string | null>(scenarios[0]?.id ?? null);
  const [text, setText] = useState(scenarios[0]?.text ?? "");
  const [state, dispatch] = useReducer(runReducer, undefined, initialRunState);
  const abortRef = useRef<AbortController | null>(null);
  const resultRef = useRef<HTMLDivElement>(null);

  const running = state.phase === "running";

  function pick(s: Scenario) {
    setSelected(s.id);
    setText(s.text);
  }

  async function run(opts: { sample?: boolean } = {}) {
    abortRef.current?.abort();
    const controller = new AbortController();
    abortRef.current = controller;
    dispatch({ type: "start" });
    try {
      const res = await fetch("/api/analyze", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ scenarioId: selected ?? undefined, text, sample: opts.sample }),
        signal: controller.signal,
      });
      if (!res.ok || !res.body) {
        const data = await res.json().catch(() => ({}));
        dispatch({ type: "fail", message: data.error ?? `Request failed (${res.status}).` });
        return;
      }
      const reader = res.body.getReader();
      const decoder = new TextDecoder();
      let buffer = "";
      let gotFinal = false;
      while (true) {
        const { done, value } = await reader.read();
        if (done) break;
        buffer += decoder.decode(value, { stream: true });
        const lines = buffer.split("\n");
        buffer = lines.pop() ?? "";
        for (const line of lines) {
          if (!line.trim()) continue;
          const event = JSON.parse(line) as RunEvent;
          if (event.type === "final") {
            gotFinal = true;
            setTimeout(() => resultRef.current?.scrollIntoView({ behavior: "smooth", block: "start" }), 150);
          }
          if (event.type === "error") gotFinal = true;
          dispatch({ type: "event", event });
        }
      }
      if (!gotFinal) dispatch({ type: "fail", message: "The connection closed before the agents finished. Please retry." });
    } catch (err) {
      if ((err as Error).name === "AbortError") return;
      dispatch({ type: "fail", message: "Couldn't reach the server. Check your connection and retry." });
    }
  }

  return (
    <div className="mx-auto w-full max-w-7xl px-4 pb-16 sm:px-6">
      <header className="flex flex-col gap-4 py-8 sm:py-10 lg:flex-row lg:items-end lg:justify-between">
        <div className="max-w-2xl">
          <div className="flex items-center gap-2 text-sm text-amber-300">
            <span className="relative flex size-2.5">
              <span className="absolute inline-flex h-full w-full animate-ping rounded-full bg-amber-400 opacity-60" />
              <span className="relative inline-flex size-2.5 rounded-full bg-amber-400" />
            </span>
            Change Impact Pod
          </div>
          <h1 className="mt-2 text-4xl font-semibold tracking-tight sm:text-5xl">Blast Radius</h1>
          <p className="mt-3 text-base text-muted-foreground sm:text-lg">
            Describe a planned IT change. Six AI agents map what it touches, plan the work, score the risk, draft the
            comms, and check each other&apos;s output before you get a rollout pack.
          </p>
        </div>
        <div className="flex flex-wrap gap-2 lg:justify-end">
          <Badge variant="outline">Fictional company: Northwind Retail</Badge>
          {modeBadge}
          <Badge variant="outline">≤ 8 model calls per run</Badge>
        </div>
      </header>

      <div className="grid gap-6 lg:grid-cols-[minmax(0,420px)_minmax(0,1fr)]">
        <section className="space-y-5">
          <div className="rounded-2xl border bg-card/40 p-4">
            <h2 className="text-sm font-medium">1 · Pick a scenario or write your own</h2>
            <div className="mt-3 grid gap-2">
              {scenarios.map((s) => (
                <button
                  key={s.id}
                  type="button"
                  onClick={() => pick(s)}
                  disabled={running}
                  className={cn(
                    "rounded-xl border p-3 text-left transition-colors hover:border-amber-500/50 disabled:opacity-60",
                    selected === s.id ? "border-amber-500/70 bg-amber-500/10" : "bg-background/40",
                  )}
                >
                  <div className="text-sm font-medium">{s.title}</div>
                  <div className="text-xs text-muted-foreground">{s.tagline}</div>
                </button>
              ))}
            </div>
            <label htmlFor="change" className="mt-4 mb-1.5 block text-xs text-muted-foreground">
              Change request
            </label>
            <Textarea
              id="change"
              value={text}
              onChange={(e) => {
                setText(e.target.value.slice(0, MAX_CHARS));
                setSelected(scenarios.find((s) => s.text === e.target.value)?.id ?? null);
              }}
              rows={7}
              disabled={running}
              placeholder="e.g. We're retiring the legacy SMS provider next month and moving OTP messages to a new vendor…"
              className="resize-y text-sm"
            />
            <div className="mt-1 flex justify-between text-[11px] text-muted-foreground">
              <span>Public or made-up details only. No client or internal data.</span>
              <span>
                {text.length}/{MAX_CHARS}
              </span>
            </div>
            <div className="mt-4 flex flex-wrap gap-2">
              <Button size="lg" onClick={() => run()} disabled={running || text.trim().length < 40} className="flex-1 bg-amber-500 text-black hover:bg-amber-400">
                {running ? <Loader2 className="animate-spin" /> : <Play />}
                {running ? "Agents working…" : "Analyze change"}
              </Button>
              {state.phase !== "idle" && !running && (
                <Button size="lg" variant="outline" onClick={() => dispatch({ type: "reset" })}>
                  <RotateCcw /> Reset
                </Button>
              )}
            </div>
          </div>

          <div className="rounded-2xl border bg-card/40 p-4">
            <div className="mb-3 flex items-center justify-between gap-2">
              <h2 className="text-sm font-medium">2 · Agent timeline</h2>
              {state.mode && (
                <Badge variant="outline" className="text-[11px]">
                  {state.mode}
                </Badge>
              )}
            </div>
            {state.status && (
              <div className="mb-3 flex items-center gap-2 rounded-lg bg-amber-500/10 px-3 py-2 text-xs text-amber-200">
                <Loader2 className="size-3.5 animate-spin" /> {state.status}
              </div>
            )}
            <AgentTimeline state={state} />
          </div>
        </section>

        <section ref={resultRef} className="scroll-mt-6">
          <div className="min-h-[420px] rounded-2xl border bg-card/40 p-4 sm:p-6 lg:sticky lg:top-6">
            {state.pack ? (
              <RolloutPack pack={state.pack} />
            ) : state.phase === "error" ? (
              <div className="flex h-full min-h-[380px] flex-col items-center justify-center gap-4 text-center">
                <div className="max-w-sm">
                  <h2 className="text-lg font-medium">The run didn&apos;t finish</h2>
                  <p className="mt-1 text-sm text-muted-foreground">{state.error}</p>
                </div>
                <div className="flex flex-wrap justify-center gap-2">
                  <Button onClick={() => run()}>
                    <RotateCcw /> Retry
                  </Button>
                  <Button variant="outline" onClick={() => run({ sample: true })}>
                    <History /> View a recorded run
                  </Button>
                </div>
              </div>
            ) : running ? (
              <RunProgress state={state} />
            ) : (
              <EmptyState onSample={() => run({ sample: true })} />
            )}
          </div>
        </section>
      </div>
    </div>
  );
}

function RunProgress({ state }: { state: RunState }) {
  const done = AGENT_IDS.filter((id) => ["done", "fallback"].includes(state.agents[id].status)).length;
  const current = AGENT_IDS.find((id) => state.agents[id].status === "running");
  return (
    <div className="flex h-full min-h-[380px] flex-col justify-center gap-5">
      <div>
        <Loader2 className="size-6 animate-spin text-amber-400" />
        <h2 className="mt-3 text-xl font-semibold">
          {current ? `${AGENT_META[current].name} is working…` : done ? "Handing off to the next agent…" : "Starting the agents…"}
        </h2>
        <p className="mt-1 text-sm text-muted-foreground">
          {done} of 6 agents finished. Each step, tool call and handoff shows up in the timeline. The rollout pack
          appears here once the Verifier signs off.
        </p>
      </div>
      <div className="h-1.5 overflow-hidden rounded-full bg-muted">
        <div className="h-full rounded-full bg-amber-400 transition-all duration-500" style={{ width: `${(done / 6) * 100}%` }} />
      </div>
      <ol className="grid gap-2 sm:grid-cols-2">
        {AGENT_IDS.map((id) => {
          const a = state.agents[id];
          return (
            <li
              key={id}
              className={cn(
                "flex items-center gap-3 rounded-xl border p-3 text-sm transition-colors",
                a.status === "running" && "border-amber-500/60 bg-amber-500/10",
                a.status === "waiting" && "opacity-50",
              )}
            >
              {a.status === "running" ? (
                <Loader2 className="size-4 animate-spin text-amber-400" />
              ) : a.status === "waiting" ? (
                <span className="size-4 rounded-full border border-muted-foreground/40" />
              ) : (
                <span className="flex size-4 items-center justify-center rounded-full bg-emerald-500/20 text-[10px] text-emerald-300">✓</span>
              )}
              <div className="min-w-0">
                <div className="font-medium">{AGENT_META[id].name}</div>
                <div className="truncate text-xs text-muted-foreground">{a.summary || AGENT_META[id].role}</div>
              </div>
            </li>
          );
        })}
      </ol>
    </div>
  );
}

function EmptyState({ onSample }: { onSample: () => void }) {
  return (
    <div className="flex h-full min-h-[380px] flex-col justify-center gap-6">
      <div>
        <Sparkles className="size-6 text-amber-400" />
        <h2 className="mt-3 text-xl font-semibold">Your rollout pack appears here</h2>
        <p className="mt-1 max-w-lg text-sm text-muted-foreground">
          Impacted systems, a phased task list, a blast-radius score with mitigations, ready-to-send comms, and the
          Verifier&apos;s checks. Copy it as Markdown or export the tasks as CSV.
        </p>
      </div>
      <ol className="grid gap-2 sm:grid-cols-2">
        {AGENT_IDS.map((id, i) => (
          <li key={id} className="flex gap-3 rounded-xl border bg-background/40 p-3">
            <span className="font-mono text-xs text-amber-300">{String(i + 1).padStart(2, "0")}</span>
            <div>
              <div className="text-sm font-medium">{AGENT_META[id].name}</div>
              <div className="text-xs text-muted-foreground">{AGENT_META[id].role}</div>
            </div>
          </li>
        ))}
      </ol>
      <div>
        <Button variant="outline" onClick={onSample}>
          <History /> Watch a recorded run first
        </Button>
      </div>
    </div>
  );
}
