import { z } from "zod";
import { getCachedRun, setCachedRun } from "@/lib/cache";
import { isLiveMode } from "@/lib/llm";
import { runPipeline } from "@/lib/orchestrator";
import { acquireRunSlot, checkVisitorLimit } from "@/lib/rate-limit";
import { getSampleRun } from "@/lib/sample-runs";
import { getScenario } from "@/lib/scenarios";
import type { RunEvent, RunMode } from "@/lib/types";

export const maxDuration = 120;

const BodySchema = z.object({
  scenarioId: z.string().optional(),
  text: z.string().optional(),
  sample: z.boolean().optional(),
});

const MIN_CHARS = 40;
const MAX_CHARS = 3000;

const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

function replayDelay(e: RunEvent): number {
  if (e.type === "agent_start") return 450;
  if (e.type === "tool_call") return 160;
  if (e.type === "agent_done") return 250;
  return 90;
}

function relabel(e: RunEvent, mode: RunMode): RunEvent {
  if (e.type === "run_start") return { ...e, mode };
  if (e.type === "final") return { ...e, pack: { ...e.pack, stats: { ...e.pack.stats, mode } } };
  return e;
}

export async function POST(request: Request) {
  const parsed = BodySchema.safeParse(await request.json().catch(() => ({})));
  if (!parsed.success) return Response.json({ error: "Invalid request body" }, { status: 400 });
  const { scenarioId, sample } = parsed.data;
  const scenario = getScenario(scenarioId);
  const text = (parsed.data.text ?? scenario?.text ?? "").trim();
  const isPreset = Boolean(scenario && text === scenario.text.trim());

  if (sample) {
    const events = getSampleRun(scenario?.id);
    return stream(async (emit) => {
      for (const e of events) {
        await sleep(replayDelay(e));
        emit(relabel(e, "sample"));
      }
    });
  }

  if (text.length < MIN_CHARS)
    return Response.json({ error: `Describe the change in at least ${MIN_CHARS} characters.` }, { status: 400 });
  if (text.length > MAX_CHARS)
    return Response.json({ error: `Keep the change description under ${MAX_CHARS} characters.` }, { status: 400 });

  const live = isLiveMode();

  if (isPreset && live) {
    const cached = await getCachedRun(scenario!.id);
    if (cached)
      return stream(async (emit) => {
        for (const e of cached) {
          await sleep(replayDelay(e));
          emit(relabel(e, "cached"));
        }
      });
  }

  if (live) {
    const ip = request.headers.get("x-forwarded-for")?.split(",")[0]?.trim() || "local";
    const limit = await checkVisitorLimit(ip);
    if (!limit.ok) return Response.json({ error: limit.reason, rateLimited: true }, { status: 429 });
  }

  return stream(async (emit) => {
    const release = await acquireRunSlot(() =>
      emit({ type: "status", message: "Other runs are in progress. Queued, starting in a few seconds…" }),
    );
    const recorded: RunEvent[] = [];
    try {
      await runPipeline(
        text,
        (e) => {
          recorded.push(e);
          if (live) emit(e);
        },
        live,
      );
      if (!live)
        for (const e of recorded) {
          await sleep(replayDelay(e));
          emit(e);
        }
      if (isPreset && live) await setCachedRun(scenario!.id, recorded.filter((e) => e.type !== "status"));
    } finally {
      release();
    }
  });
}

function stream(run: (emit: (e: RunEvent) => void) => Promise<void>): Response {
  const encoder = new TextEncoder();
  const body = new ReadableStream({
    async start(controller) {
      const emit = (e: RunEvent) => controller.enqueue(encoder.encode(JSON.stringify(e) + "\n"));
      try {
        await run(emit);
      } catch (err) {
        console.error("[analyze] run failed", err);
        emit({
          type: "error",
          message: "The agents hit an unexpected error. You can retry, or view a recorded run.",
          retryable: true,
        });
      } finally {
        controller.close();
      }
    },
  });
  return new Response(body, {
    headers: {
      "Content-Type": "application/x-ndjson; charset=utf-8",
      "Cache-Control": "no-store",
      "X-Accel-Buffering": "no",
    },
  });
}
