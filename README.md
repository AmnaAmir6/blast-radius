# Blast Radius: Change Impact Pod

Describe a planned IT change (an API sunset, a database region move, a vendor swap) and six AI
agents turn it into a **verified rollout pack**:

- the systems it touches, directly and downstream, found by searching a service catalog and its dependency graph
- a phased task list with owner teams and priorities
- a blast-radius score with the factors behind it, plus mitigations
- a ready-to-send manager email, engineer Slack post and customer notice
- the Verifier's coverage checks. Gaps it finds go back to the Task Planner before you see the result.

Every agent step, tool call and handoff streams live in the UI. Built for the SSI Agent-A-Thon 2026.

> All data is fictional (a made-up company, "Northwind Retail"). Output is a draft for human review.

## The agents

| # | Agent | Model | What it does |
|---|---|---|---|
| 1 | Change Interpreter | Haiku | Structures the request into a brief and search terms |
| 2 | Impact Mapper | Sonnet + tools | Calls `search_catalog` and `get_dependents` to find direct and downstream systems |
| 3 | Task Planner | Haiku + template tool | Builds phased work items for the impacted systems |
| 4 | Risk Assessor | Scoring tool + Sonnet | Scores the blast radius deterministically, explains it, proposes mitigations |
| 5 | Comms Writer | Haiku | Drafts manager, engineer and customer messages |
| 6 | Verifier | Rules + Sonnet | Checks coverage, sends gaps back to the planner once, then reviews the pack |

The Task Planner and Risk Assessor run in parallel. See [docs/ARCHITECTURE.md](docs/ARCHITECTURE.md)
for the flow diagram, agent contracts and verifier rules.

## Project layout

```
app/
  page.tsx                 UI entry
  api/analyze/route.ts     streaming endpoint: validation, limits, cache, pipeline
components/
  change-impact-app.tsx    input, run state, layout
  agent-timeline.tsx       live agent cards, tool calls, handoffs, verifier loop
  rollout-pack.tsx         result tabs, Markdown copy, CSV export
lib/
  orchestrator.ts          runs the six agents, handoffs, parallel step, verifier loop
  agents/                  one file per agent (live prompt + deterministic fallback)
  tools/                   catalog search, dependency graph, task templates, risk scoring
  llm.ts                   LiteLLM client: call cap, 429 backoff, JSON validation
  rate-limit.ts            requests/minute limiter, run queue, per-visitor limits
  cache.ts                 preset result cache
data/                      fictional catalog, templates, scenarios, recorded runs
docs/ARCHITECTURE.md       diagram, contracts
```

## Security

- The LiteLLM key is read only from environment variables. `.env*` files are git-ignored (except `.env.example`, which has no secrets).
- Pasted input is limited to 3,000 characters, and the UI reminds users to use only public or made-up details.
