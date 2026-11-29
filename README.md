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
for the flow diagram, agent contracts, verifier rules and request budget.

## Run it locally

Requirements: Node.js 20 or later.

```bash
npm install
cp .env.example .env.local     # then paste your LiteLLM key into LITELLM_API_KEY
npm run dev                    # http://localhost:4317
```

**No key?** Leave `LITELLM_API_KEY` empty and the app runs in **mock mode**: the same pipeline,
tools and UI, with deterministic agent logic instead of model calls. This is handy for UI work
because it costs nothing.

### Useful scripts

| Command | What it does |
|---|---|
| `npm run dev` | Dev server on port 4317 |
| `npm run smoke` | Runs one full pipeline in the terminal and prints the agent trace (about 8 model calls when live) |
| `npm run record` | Re-records the three fallback runs in `data/sample-runs/` (about 24 model calls when live) |
| `npm run typecheck` / `npm run lint` / `npm run build` | Checks |

Once your key works, run `npm run record` so the "View a recorded run" fallback shows real Claude output.
The committed recordings were made in mock mode.

## Deploy to Vercel

1. Push this repo to your own public GitHub repo.
2. In Vercel: **Add New → Project**, then import the repo. The defaults work for this Next.js app.
3. Under **Settings → Environment Variables**, add `LITELLM_API_KEY` (and optionally the other values
   from `.env.example`).
4. Deploy. If you add or change env vars later, redeploy so the change takes effect.
5. Optional: add **Upstash Redis** from the Vercel Marketplace (free tier). It sets
   `UPSTASH_REDIS_REST_URL` and `UPSTASH_REDIS_REST_TOKEN`, which gives an exact app-wide rate limit and a shared cache.

The API route allows up to 120 seconds per run (`maxDuration`). A live run usually takes 30–60 seconds.

## Staying inside the LiteLLM limits

The key allows **60 requests a minute** and **$25 in total**, shared by every visitor and by judging.

- Each run makes a fixed **7–8 model calls**, with a hard cap of 10 per run (retries included).
- An app-wide limiter keeps the app under **45 requests a minute**; calls wait for capacity rather than fail.
- `429` responses are retried with backoff (at most twice).
- Presets that ran in the last 30 minutes are replayed from cache, so they cost 0 calls.
- Each visitor gets 3 live runs a minute and 15 a day; at most 4 runs execute at once per instance.
- If a model call fails, that agent's deterministic fallback finishes the step, so the app never dead-ends.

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
docs/ARCHITECTURE.md       diagram, contracts, request budget
```

## Security

- The LiteLLM key is read only from environment variables. `.env*` files are git-ignored (except `.env.example`, which has no secrets).
- Pasted input is limited to 3,000 characters, and the UI reminds users to use only public or made-up details.
