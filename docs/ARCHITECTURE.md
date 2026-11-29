# Architecture

Blast Radius is a Next.js app with one streaming API route (`POST /api/analyze`). The route runs a
six-agent pipeline written in plain TypeScript (`lib/orchestrator.ts`) and streams every agent
step, tool call and handoff to the browser as newline-delimited JSON.

## Agent flow

```mermaid
flowchart TD
  U[Change request<br/>preset or pasted text] --> I

  I["1 · Change Interpreter<br/><i>Haiku</i><br/>structured brief + search terms"] -->|brief| M
  M["2 · Impact Mapper<br/><i>Sonnet + tools</i><br/>search_catalog · get_dependents"] -->|impacted systems| P
  M -->|impacted systems| R

  subgraph parallel [Run in parallel]
    P["3 · Task Planner<br/><i>Haiku + get_task_template</i><br/>phased work items"]
    R["4 · Risk Assessor<br/><i>score_risk tool + Sonnet</i><br/>blast radius + mitigations"]
  end

  P -->|tasks| C
  R -->|risk| C
  C["5 · Comms Writer<br/><i>Haiku</i><br/>manager email · Slack · customer notice"] -->|full pack| V
  V["6 · Verifier<br/><i>coverage rules + Sonnet review</i>"]
  V -->|gaps found, once| P
  V -->|pass| OUT[Rollout pack]
```

## Agents and contracts

| Agent | Model | Tools (run in code) | Output |
|---|---|---|---|
| Change Interpreter | Haiku | none | `ChangeBrief`: title, change type, summary, search keywords, timeline, reversible, customer impact |
| Impact Mapper | Sonnet | `search_catalog(query)`, `get_dependents(system_id)` | Impacted systems (direct / downstream) with reasons; ids not returned by a tool are blocked |
| Task Planner | Haiku | `get_task_template(changeType)` | 8–14 tasks with system, owner team, priority, phase |
| Risk Assessor | Sonnet | `score_risk(...)` (deterministic weights) | Score 0–100, level, factor breakdown, explanation, mitigations |
| Comms Writer | Haiku | none | Manager email, engineer Slack post, customer notice (only if customer-facing systems are hit) |
| Verifier | Sonnet | `check_coverage` (rules) | Pass/fail checks, confidence, review notes. Sends gaps back to the Task Planner once |

All schemas live in `lib/types.ts` and are validated with zod. Invalid JSON gets one retry.

### Verifier rules

1. Every directly impacted or critical system has at least one task.
2. A reversible change has a rollback task; an irreversible one has a go/no-go gate or backup task.
3. A high-risk change has a change-freeze or maintenance-window task.
4. Customer-facing impact has a customer notice.
5. Every cited system exists in the service catalog (hallucination guard).

If rules 1–3 fail, the Verifier sends the issues to the Task Planner, which adds only the missing
tasks. The rules then run again before the final Sonnet review.

## Request budget (60 requests/minute on the LiteLLM key)

| Step | Requests |
|---|---|
| Interpreter | 1 |
| Impact Mapper | 2 (one tool-planning turn with parallel tool calls, one final turn) |
| Task Planner | 1 |
| Risk Assessor | 1 |
| Comms Writer | 1 |
| Verifier review | 1 |
| Verifier loop (only if gaps) | +1 |
| **Total** | **7, at most 8** |

Safeguards:

- **Per-run hard cap:** `LlmSession` stops at 10 requests, retries included (`lib/llm.ts`).
- **App-wide limiter:** at most 45 requests in any minute (Upstash Redis when configured, otherwise
  30 per serverless instance). Calls wait for capacity instead of failing (`lib/rate-limit.ts`).
- **429 handling:** respects `Retry-After`, otherwise backs off 2s then 4s, at most 2 retries.
- **Concurrency:** at most 4 runs per instance; extra runs queue.
- **Per-visitor limit:** 3 live runs a minute, 15 a day.
- **Preset cache:** a preset that ran live in the last 30 minutes is replayed from cache (0 requests).
- **Recorded runs:** `data/sample-runs/*.json` are replayed if a run fails or limits are hit.
- **Fallbacks:** if a live model call fails, that agent's deterministic fallback finishes the step,
  so the run still completes.

## Data

All data is fictional: a made-up company ("Northwind Retail") with 22 systems in
`data/catalog.json`, task templates in `data/task-templates.json`, and three preset change requests
in `data/scenarios.json`. No client or internal data is used.
