const url = process.env.UPSTASH_REDIS_REST_URL;
const token = process.env.UPSTASH_REDIS_REST_TOKEN;

export const hasRedis = Boolean(url && token);

type Command = (string | number)[];

export async function redisPipeline(commands: Command[]): Promise<unknown[]> {
  if (!url || !token) throw new Error("Redis is not configured");
  const res = await fetch(`${url}/pipeline`, {
    method: "POST",
    headers: { Authorization: `Bearer ${token}`, "Content-Type": "application/json" },
    body: JSON.stringify(commands),
    cache: "no-store",
  });
  if (!res.ok) throw new Error(`Redis error ${res.status}`);
  const data = (await res.json()) as { result?: unknown; error?: string }[];
  return data.map((d) => {
    if (d.error) throw new Error(d.error);
    return d.result;
  });
}

export async function incrWithTtl(key: string, ttlSeconds: number): Promise<number> {
  const [count] = await redisPipeline([
    ["INCR", key],
    ["EXPIRE", key, ttlSeconds, "NX"],
  ]);
  return Number(count);
}
