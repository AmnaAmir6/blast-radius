"use client";

import { Check, ClipboardCopy, Download, RotateCcw, XCircle } from "lucide-react";
import { useState } from "react";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { download, packToMarkdown, tasksToCsv } from "@/lib/export";
import type { RolloutPack as Pack, Task } from "@/lib/types";
import { cn } from "@/lib/utils";

const LEVEL_STYLES = {
  high: "text-red-300 bg-red-500/15 border-red-500/30",
  medium: "text-amber-300 bg-amber-500/15 border-amber-500/30",
  low: "text-emerald-300 bg-emerald-500/15 border-emerald-500/30",
};

const TIER_STYLES = {
  critical: "border-red-500/40 text-red-300",
  high: "border-amber-500/40 text-amber-300",
  medium: "border-border text-muted-foreground",
};

function CopyButton({ text, label = "Copy" }: { text: string; label?: string }) {
  const [copied, setCopied] = useState(false);
  return (
    <Button
      variant="outline"
      size="sm"
      onClick={() => {
        navigator.clipboard.writeText(text);
        setCopied(true);
        setTimeout(() => setCopied(false), 1500);
      }}
    >
      {copied ? <Check /> : <ClipboardCopy />}
      {copied ? "Copied" : label}
    </Button>
  );
}

function RiskGauge({ score, level }: { score: number; level: Pack["risk"]["level"] }) {
  const color = level === "high" ? "#f87171" : level === "medium" ? "#fbbf24" : "#34d399";
  const r = 42;
  const c = Math.PI * r;
  return (
    <div className="relative flex w-40 flex-col items-center">
      <svg viewBox="0 0 100 56" className="w-full">
        <path d="M8 50 A42 42 0 0 1 92 50" fill="none" stroke="currentColor" strokeWidth="8" className="text-muted" strokeLinecap="round" />
        <path
          d="M8 50 A42 42 0 0 1 92 50"
          fill="none"
          stroke={color}
          strokeWidth="8"
          strokeLinecap="round"
          strokeDasharray={c}
          strokeDashoffset={c * (1 - score / 100)}
          style={{ transition: "stroke-dashoffset 900ms ease" }}
        />
      </svg>
      <div className="-mt-7 text-3xl font-semibold tabular-nums">{score}</div>
      <div className="text-xs tracking-wide text-muted-foreground uppercase">blast radius</div>
    </div>
  );
}

const PHASES: Task["phase"][] = ["prepare", "execute", "verify"];

export function RolloutPack({ pack }: { pack: Pack }) {
  const { brief, impact, tasks, risk, comms, verification, stats } = pack;
  const direct = impact.filter((s) => s.impact === "direct");
  const downstream = impact.filter((s) => s.impact === "downstream");
  const teams = new Set(impact.map((s) => s.team));
  const slug = brief.title.toLowerCase().replace(/[^a-z0-9]+/g, "-").slice(0, 40);

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-start gap-3">
        <div className="min-w-0 flex-1">
          <p className="text-xs tracking-wider text-amber-300/80 uppercase">Rollout pack</p>
          <h2 className="text-xl font-semibold text-balance">{brief.title}</h2>
          <div className="mt-1.5 flex flex-wrap gap-1.5">
            <Badge variant="outline">{brief.changeType.replace(/_/g, " ")}</Badge>
            <Badge variant="outline" className={brief.reversible ? "" : "border-red-500/40 text-red-300"}>
              {brief.reversible ? "reversible" : "not reversible"}
            </Badge>
            <Badge variant="outline">⏱ {brief.timeline}</Badge>
          </div>
        </div>
        <div className="flex gap-2">
          <CopyButton text={packToMarkdown(pack)} label="Copy as Markdown" />
          <Button variant="outline" size="sm" onClick={() => download(`${slug}-tasks.csv`, tasksToCsv(pack), "text/csv")}>
            <Download /> Tasks CSV
          </Button>
        </div>
      </div>

      <Tabs defaultValue="overview">
        <TabsList className="w-full overflow-x-auto sm:w-fit">
          <TabsTrigger value="overview">Overview</TabsTrigger>
          <TabsTrigger value="impact">Impact ({impact.length})</TabsTrigger>
          <TabsTrigger value="tasks">Tasks ({tasks.length})</TabsTrigger>
          <TabsTrigger value="risk">Risk</TabsTrigger>
          <TabsTrigger value="comms">Comms</TabsTrigger>
          <TabsTrigger value="checks">Checks</TabsTrigger>
        </TabsList>

        <TabsContent value="overview" className="mt-3 space-y-4">
          <div className="grid gap-4 rounded-xl border bg-card/60 p-4 sm:grid-cols-[auto_1fr] sm:items-center">
            <RiskGauge score={risk.score} level={risk.level} />
            <div className="grid grid-cols-2 gap-3 sm:grid-cols-4">
              {[
                ["Direct systems", direct.length],
                ["Downstream", downstream.length],
                ["Teams", teams.size],
                ["Work items", tasks.length],
              ].map(([label, value]) => (
                <div key={label} className="rounded-lg bg-muted/50 p-3">
                  <div className="text-2xl font-semibold tabular-nums">{value}</div>
                  <div className="text-xs text-muted-foreground">{label}</div>
                </div>
              ))}
            </div>
          </div>
          <div className="rounded-xl border bg-card/60 p-4">
            <h3 className="mb-2 text-sm font-medium">What&apos;s changing</h3>
            <ul className="list-disc space-y-1 pl-5 text-sm text-foreground/85">
              {brief.summary.map((s) => (
                <li key={s}>{s}</li>
              ))}
            </ul>
          </div>
          <div className={cn("rounded-xl border p-4 text-sm", verification.passed ? "border-emerald-500/30 bg-emerald-500/5" : "border-amber-500/30 bg-amber-500/5")}>
            <span className="font-medium">
              {verification.passed ? "Verified" : "Verified with open items"} · confidence {verification.confidence}%
            </span>
            {verification.loopedBack && (
              <span className="text-muted-foreground"> · Verifier sent the plan back once and {verification.tasksAdded} task(s) were added.</span>
            )}
          </div>
          <p className="text-xs text-muted-foreground">
            {stats.mode === "live" && `Live run · ${stats.llmCalls} model calls · ${(stats.durationMs / 1000).toFixed(1)}s`}
            {stats.mode === "cached" && "Cached result of a recent live run of this preset (saves the shared request budget)."}
            {stats.mode === "sample" && "Recorded run, replayed. Start a new run to see the agents work live."}
            {stats.mode === "mock" && "Mock mode: no LiteLLM key configured, agents used deterministic logic."}
          </p>
        </TabsContent>

        <TabsContent value="impact" className="mt-3">
          <div className="overflow-hidden rounded-xl border">
            <table className="w-full text-sm">
              <thead className="bg-muted/50 text-left text-xs text-muted-foreground">
                <tr>
                  <th className="p-2.5 font-medium">System</th>
                  <th className="hidden p-2.5 font-medium md:table-cell">Team</th>
                  <th className="p-2.5 font-medium">Impact</th>
                  <th className="hidden p-2.5 font-medium lg:table-cell">Why</th>
                </tr>
              </thead>
              <tbody>
                {impact.map((s) => (
                  <tr key={s.id} className="border-t align-top">
                    <td className="p-2.5">
                      <div className="font-medium">{s.name}</div>
                      <div className="mt-1 flex flex-wrap gap-1">
                        <Badge variant="outline" className={TIER_STYLES[s.tier]}>{s.tier}</Badge>
                        {s.customerFacing && <Badge variant="outline">customer-facing</Badge>}
                        {["PII", "PCI"].includes(s.dataClass) && <Badge variant="outline">{s.dataClass}</Badge>}
                      </div>
                      <p className="mt-1 text-xs text-muted-foreground lg:hidden">{s.reason}</p>
                    </td>
                    <td className="hidden p-2.5 text-muted-foreground md:table-cell">{s.team}</td>
                    <td className="p-2.5">
                      <Badge variant={s.impact === "direct" ? "default" : "secondary"}>{s.impact}</Badge>
                    </td>
                    <td className="hidden p-2.5 text-muted-foreground lg:table-cell">{s.reason}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </TabsContent>

        <TabsContent value="tasks" className="mt-3 space-y-4">
          {PHASES.map((phase) => {
            const list = tasks.filter((t) => t.phase === phase);
            if (!list.length) return null;
            return (
              <div key={phase}>
                <h3 className="mb-2 text-xs font-medium tracking-wider text-muted-foreground uppercase">{phase}</h3>
                <div className="space-y-1.5">
                  {list.map((t) => (
                    <div key={t.id} className={cn("flex items-start gap-3 rounded-lg border bg-card/60 p-2.5 text-sm", t.addedByVerifier && "border-sky-500/40 bg-sky-500/5")}>
                      <span className="mt-0.5 font-mono text-xs text-muted-foreground">{t.id}</span>
                      <Badge variant="outline" className={t.priority === "P1" ? "border-red-500/40 text-red-300" : t.priority === "P2" ? "border-amber-500/40 text-amber-300" : ""}>
                        {t.priority}
                      </Badge>
                      <div className="min-w-0 flex-1">
                        <div>{t.title}</div>
                        <div className="mt-0.5 text-xs text-muted-foreground">
                          {t.ownerTeam}
                          {t.systemId !== "all" && ` · ${t.systemId}`}
                          {t.addedByVerifier && (
                            <span className="ml-1.5 inline-flex items-center gap-1 text-sky-300">
                              <RotateCcw className="size-3" /> added after verifier check
                            </span>
                          )}
                        </div>
                      </div>
                    </div>
                  ))}
                </div>
              </div>
            );
          })}
        </TabsContent>

        <TabsContent value="risk" className="mt-3 space-y-4">
          <div className="flex flex-wrap items-center gap-4 rounded-xl border bg-card/60 p-4">
            <RiskGauge score={risk.score} level={risk.level} />
            <div className="min-w-0 flex-1">
              <span className={cn("inline-block rounded-md border px-2 py-0.5 text-xs font-medium uppercase", LEVEL_STYLES[risk.level])}>{risk.level} risk</span>
              <p className="mt-2 text-sm text-foreground/85">{risk.explanation}</p>
            </div>
          </div>
          <div className="rounded-xl border bg-card/60 p-4">
            <h3 className="mb-3 text-sm font-medium">Score breakdown (deterministic scoring tool)</h3>
            <div className="space-y-2">
              {risk.factors.map((f) => (
                <div key={f.label} className="text-sm">
                  <div className="flex justify-between gap-3">
                    <span className="text-foreground/85">{f.label}</span>
                    <span className="font-mono text-xs text-muted-foreground">+{f.points}</span>
                  </div>
                  <div className="mt-1 h-1.5 rounded-full bg-muted">
                    <div className="h-full rounded-full bg-amber-400/80" style={{ width: `${(f.points / 25) * 100}%` }} />
                  </div>
                </div>
              ))}
            </div>
          </div>
          <div className="rounded-xl border bg-card/60 p-4">
            <h3 className="mb-2 text-sm font-medium">Mitigations</h3>
            <ul className="list-disc space-y-1 pl-5 text-sm text-foreground/85">
              {risk.mitigations.map((m) => (
                <li key={m}>{m}</li>
              ))}
            </ul>
          </div>
        </TabsContent>

        <TabsContent value="comms" className="mt-3 space-y-4">
          <div className="rounded-xl border bg-card/60 p-4">
            <div className="mb-2 flex items-center justify-between gap-2">
              <h3 className="text-sm font-medium">Manager email</h3>
              <CopyButton text={`Subject: ${comms.managerEmail.subject}\n\n${comms.managerEmail.body}`} />
            </div>
            <p className="text-sm font-medium text-amber-200/90">{comms.managerEmail.subject}</p>
            <p className="mt-2 text-sm whitespace-pre-wrap text-foreground/85">{comms.managerEmail.body}</p>
          </div>
          <div className="rounded-xl border bg-card/60 p-4">
            <div className="mb-2 flex items-center justify-between gap-2">
              <h3 className="text-sm font-medium">Engineer Slack post</h3>
              <CopyButton text={comms.engineerSlack} />
            </div>
            <p className="text-sm whitespace-pre-wrap text-foreground/85">{comms.engineerSlack}</p>
          </div>
          <div className="rounded-xl border bg-card/60 p-4">
            <div className="mb-2 flex items-center justify-between gap-2">
              <h3 className="text-sm font-medium">Customer notice</h3>
              {comms.customerNotice && <CopyButton text={comms.customerNotice} />}
            </div>
            <p className="text-sm whitespace-pre-wrap text-foreground/85">
              {comms.customerNotice ?? "Not needed: no customer-facing systems are affected."}
            </p>
          </div>
        </TabsContent>

        <TabsContent value="checks" className="mt-3 space-y-4">
          <div className="space-y-1.5">
            {verification.checks.map((c) => (
              <div key={c.rule} className="flex items-start gap-2.5 rounded-lg border bg-card/60 p-2.5 text-sm">
                {c.passed ? <Check className="mt-0.5 size-4 text-emerald-400" /> : <XCircle className="mt-0.5 size-4 text-red-400" />}
                <div>
                  <div>{c.rule}</div>
                  <div className="text-xs text-muted-foreground">{c.detail}</div>
                </div>
              </div>
            ))}
          </div>
          <div className="rounded-xl border bg-card/60 p-4">
            <h3 className="mb-2 text-sm font-medium">Reviewer notes · confidence {verification.confidence}%</h3>
            <ul className="list-disc space-y-1 pl-5 text-sm text-foreground/85">
              {verification.reviewNotes.map((n) => (
                <li key={n}>{n}</li>
              ))}
            </ul>
          </div>
        </TabsContent>
      </Tabs>
    </div>
  );
}
