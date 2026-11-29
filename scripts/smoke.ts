/**
 * Runs ONE pipeline end to end and prints the agent trace. Use it to check the LiteLLM
 * connection before deploying (about 8 model calls).
 *
 *   npm run smoke
 */
import { isLiveMode } from "@/lib/llm";
import { runPipeline } from "@/lib/orchestrator";
import { SCENARIOS } from "@/lib/scenarios";

async function main() {
  const live = isLiveMode();
  console.log(`Mode: ${live ? "LIVE (LiteLLM)" : "MOCK (no LITELLM_API_KEY)"}\n`);
  const pack = await runPipeline(
    SCENARIOS[0].text,
    (e) => {
      if (e.type === "agent_start") console.log(`▶ ${e.agent} [${e.model}]`);
      if (e.type === "tool_call") console.log(`   🔧 ${e.tool}(${JSON.stringify(e.args)})`);
      if (e.type === "agent_note") console.log(`   ⚠ ${e.message}`);
      if (e.type === "agent_done") console.log(`   ✓ ${e.summary} (${e.ms}ms, ${e.llmCalls} calls${e.fallback ? ", fallback" : ""})`);
      if (e.type === "verifier_loop") console.log(`   ↩ verifier sent back: ${e.issues.join(" | ")}`);
      if (e.type === "status") console.log(`   … ${e.message}`);
    },
    live,
  );
  console.log(`\nDone in ${pack.stats.durationMs}ms with ${pack.stats.llmCalls} model calls.`);
  console.log(`Risk ${pack.risk.score}/100 (${pack.risk.level}), ${pack.impact.length} systems, ${pack.tasks.length} tasks.`);
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
