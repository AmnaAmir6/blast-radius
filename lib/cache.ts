import { hasRedis, redisPipeline } from "./redis";
import type { RunEvent } from "./types";

const TTL_SECONDS = 30 * 60;
const memory = new Map<string, { events: RunEvent[]; expires: number }>();

export async function getCachedRun(key: string): Promise<RunEvent[] | null> {
  if (hasRedis) {
    try {
      const [raw] = await redisPipeline([["GET", `run:${key}`]]);
      if (typeof raw === "string") return JSON.parse(raw) as RunEvent[];
    } catch {
      // Use memory cache below.
    }
  }
  const hit = memory.get(key);
  if (hit && hit.expires > Date.now()) return hit.events;
  return null;
}

export async function setCachedRun(key: string, events: RunEvent[]): Promise<void> {
  memory.set(key, { events, expires: Date.now() + TTL_SECONDS * 1000 });
  if (hasRedis) {
    try {
      await redisPipeline([["SET", `run:${key}`, JSON.stringify(events), "EX", TTL_SECONDS]]);
    } catch {
      // Memory cache is enough.
    }
  }
}
