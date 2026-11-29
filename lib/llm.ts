import type { ZodType } from "zod";
import { acquireLlmSlot } from "./rate-limit";

const BASE_URL = (
  process.env.LITELLM_BASE_URL || "https://apissidevbuddy-qa.ssidecisions.com/litellm/v1"
).replace(/\/$/, "");

export const MODELS = {
  sonnet: process.env.SONNET_MODEL || "claude-sonnet-5-5",
  haiku: process.env.HAIKU_MODEL || "claude-haiku",
} as const;
export type ModelKey = keyof typeof MODELS;

export const MAX_CALLS_PER_RUN = 10;

export function isLiveMode(): boolean {
  return Boolean(process.env.LITELLM_API_KEY);
}

export class CallCapReached extends Error {
  constructor() {
    super(`Per-run cap of ${MAX_CALLS_PER_RUN} model calls reached`);
  }
}

export interface ToolDef {
  name: string;
  description: string;
  parameters: Record<string, unknown>;
}

export interface ToolCall {
  name: string;
  args: Record<string, unknown>;
}

interface ChatOptions {
  model: ModelKey;
  system: string;
  user: string;
  tools?: ToolDef[];
  maxTokens?: number;
}

interface ChatResult {
  content: string;
  toolCalls: ToolCall[];
}

const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

/**
 * One LlmSession per run: it counts every request (including retries) against the cap.
 * `scoped()` returns a view that shares the run's cap but also counts its own calls,
 * so agents running in parallel report accurate per-agent numbers.
 */
export class LlmSession {
  /** Calls made through this scope. */
  own = 0;

  constructor(
    private onStatus?: (message: string) => void,
    private shared: { calls: number } = { calls: 0 },
  ) {}

  /** Calls made by the whole run. */
  get calls(): number {
    return this.shared.calls;
  }

  scoped(): LlmSession {
    return new LlmSession(this.onStatus, this.shared);
  }

  async chat(opts: ChatOptions): Promise<ChatResult> {
    const key = process.env.LITELLM_API_KEY;
    if (!key) throw new Error("LITELLM_API_KEY is not set");

    for (let attempt = 0; attempt <= 2; attempt++) {
      if (this.shared.calls >= MAX_CALLS_PER_RUN) throw new CallCapReached();
      this.shared.calls++;
      this.own++;
      await acquireLlmSlot((ms) =>
        this.onStatus?.(`Waiting ${Math.ceil(ms / 1000)}s for model capacity (60 req/min limit)…`),
      );

      const res = await fetch(`${BASE_URL}/chat/completions`, {
        method: "POST",
        headers: { Authorization: `Bearer ${key}`, "Content-Type": "application/json" },
        body: JSON.stringify({
          model: MODELS[opts.model],
          max_tokens: opts.maxTokens ?? 1200,
          temperature: 0.2,
          messages: [
            { role: "system", content: opts.system },
            { role: "user", content: opts.user },
          ],
          ...(opts.tools
            ? {
                tools: opts.tools.map((t) => ({ type: "function", function: t })),
                tool_choice: "auto",
              }
            : {}),
        }),
        signal: AbortSignal.timeout(45_000),
      });

      if (res.status === 429 && attempt < 2) {
        const retryAfter = Number(res.headers.get("retry-after"));
        const wait = Number.isFinite(retryAfter) && retryAfter > 0 ? retryAfter * 1000 : 2000 * 2 ** attempt;
        this.onStatus?.(`Gateway busy, retrying in ${Math.ceil(wait / 1000)}s…`);
        await sleep(wait);
        continue;
      }
      if (!res.ok) {
        const text = await res.text().catch(() => "");
        throw new Error(`LLM request failed (${res.status}): ${text.slice(0, 200)}`);
      }

      const data = await res.json();
      const message = data?.choices?.[0]?.message ?? {};
      const toolCalls: ToolCall[] = (message.tool_calls ?? []).flatMap(
        (tc: { function?: { name?: string; arguments?: string } }) => {
          try {
            return [{ name: tc.function?.name ?? "", args: JSON.parse(tc.function?.arguments || "{}") }];
          } catch {
            return [];
          }
        },
      );
      return { content: message.content ?? "", toolCalls };
    }
    throw new Error("LLM request failed after retries");
  }

  /** Asks for JSON, validates it, and retries once on a parse/validation failure. */
  async chatJson<T>(opts: ChatOptions & { schema: ZodType<T> }): Promise<T> {
    const system = `${opts.system}\n\nRespond with a single JSON object only. No markdown, no commentary.`;
    let user = opts.user;
    for (let attempt = 0; attempt < 2; attempt++) {
      const { content } = await this.chat({ ...opts, system, user });
      const parsed = opts.schema.safeParse(extractJson(content));
      if (parsed.success) return parsed.data;
      user = `${opts.user}\n\nYour previous reply was not valid JSON for the required shape. Return only the JSON object.`;
    }
    throw new Error("Model did not return valid JSON");
  }
}

export function extractJson(text: string): unknown {
  const fenced = text.match(/```(?:json)?\s*([\s\S]*?)```/);
  const candidate = fenced ? fenced[1] : text;
  const start = candidate.indexOf("{");
  const end = candidate.lastIndexOf("}");
  if (start === -1 || end === -1) return null;
  try {
    return JSON.parse(candidate.slice(start, end + 1));
  } catch {
    return null;
  }
}
