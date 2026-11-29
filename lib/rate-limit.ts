import { hasRedis, incrWithTtl } from "./redis";

// The LiteLLM key allows 60 requests/minute in total. We stay under it with headroom.
// Without Redis each serverless instance only sees its own traffic, so the per-instance
// budget is lower and the gateway's 429 handling in llm.ts catches the rest.
const RPM_LIMIT = Number(process.env.LLM_RPM_LIMIT || (hasRedis ? 45 : 30));
const MAX_CONCURRENT_RUNS = Number(process.env.MAX_CONCURRENT_RUNS || 4);
const RUNS_PER_MINUTE_PER_IP = 3;
const RUNS_PER_DAY_PER_IP = 15;

const localCalls: number[] = [];

const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

/** Blocks until a model call fits inside the per-minute budget. Returns ms waited. */
export async function acquireLlmSlot(onWait?: (ms: number) => void): Promise<number> {
  const started = Date.now();
  for (let attempt = 0; attempt < 30; attempt++) {
    const now = Date.now();
    if (hasRedis) {
      try {
        const windowId = Math.floor(now / 60_000);
        const count = await incrWithTtl(`llm:rpm:${windowId}`, 70);
        if (count <= RPM_LIMIT) return Date.now() - started;
        const wait = 60_000 - (now % 60_000) + Math.random() * 500;
        onWait?.(wait);
        await sleep(wait);
        continue;
      } catch {
        // Fall through to the in-memory limiter if Redis is unreachable.
      }
    }
    while (localCalls.length && now - localCalls[0] > 60_000) localCalls.shift();
    if (localCalls.length < RPM_LIMIT) {
      localCalls.push(now);
      return Date.now() - started;
    }
    const wait = 60_000 - (now - localCalls[0]) + 100;
    onWait?.(wait);
    await sleep(wait);
  }
  throw new Error("Rate limiter wait exceeded");
}

let activeRuns = 0;
const waiters: (() => void)[] = [];

export async function acquireRunSlot(onQueued?: () => void): Promise<() => void> {
  if (activeRuns >= MAX_CONCURRENT_RUNS) {
    onQueued?.();
    await new Promise<void>((resolve) => waiters.push(resolve));
  }
  activeRuns++;
  let released = false;
  return () => {
    if (released) return;
    released = true;
    activeRuns--;
    waiters.shift()?.();
  };
}

const ipHits = new Map<string, number[]>();

export async function checkVisitorLimit(
  ip: string,
): Promise<{ ok: true } | { ok: false; reason: string }> {
  const now = Date.now();
  if (hasRedis) {
    try {
      const minute = await incrWithTtl(`ip:m:${ip}:${Math.floor(now / 60_000)}`, 70);
      const day = await incrWithTtl(`ip:d:${ip}:${Math.floor(now / 86_400_000)}`, 90_000);
      if (minute > RUNS_PER_MINUTE_PER_IP)
        return { ok: false, reason: "You've started several runs in the last minute. Please wait a moment." };
      if (day > RUNS_PER_DAY_PER_IP)
        return { ok: false, reason: "Daily live-run limit reached for this visitor. Recorded runs are still available." };
      return { ok: true };
    } catch {
      // Fall back to memory.
    }
  }
  const hits = (ipHits.get(ip) ?? []).filter((t) => now - t < 86_400_000);
  const lastMinute = hits.filter((t) => now - t < 60_000).length;
  if (lastMinute >= RUNS_PER_MINUTE_PER_IP)
    return { ok: false, reason: "You've started several runs in the last minute. Please wait a moment." };
  if (hits.length >= RUNS_PER_DAY_PER_IP)
    return { ok: false, reason: "Daily live-run limit reached for this visitor. Recorded runs are still available." };
  hits.push(now);
  ipHits.set(ip, hits);
  return { ok: true };
}
