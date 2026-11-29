/**
 * Records one full run per preset scenario into data/sample-runs/*.json.
 * These recordings are the "View recorded run" fallback in the UI.
 *
 *   npm run record          # live if LITELLM_API_KEY is set in .env.local, otherwise mock
 *
 * A live recording costs about 8 model calls per scenario (~24 total).
 */
import { mkdirSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { isLiveMode } from "@/lib/llm";
import { runPipeline } from "@/lib/orchestrator";
import { SCENARIOS } from "@/lib/scenarios";
import type { RunEvent } from "@/lib/types";

async function main() {
  const live = isLiveMode();
  const dir = join(process.cwd(), "data", "sample-runs");
  mkdirSync(dir, { recursive: true });
  for (const s of SCENARIOS) {
    const events: RunEvent[] = [];
    process.stdout.write(`Recording ${s.id} (${live ? "live" : "mock"})… `);
    const pack = await runPipeline(s.text, (e) => e.type !== "status" && events.push(e), live);
    writeFileSync(join(dir, `${s.id}.json`), JSON.stringify(events, null, 1) + "\n");
    console.log(`done: ${pack.tasks.length} tasks, risk ${pack.risk.score}, ${pack.stats.llmCalls} model calls`);
  }
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
