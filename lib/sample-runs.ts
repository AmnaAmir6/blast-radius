import authV1 from "@/data/sample-runs/auth-v1-sunset.json";
import emailVendor from "@/data/sample-runs/email-vendor-swap.json";
import reportingRegion from "@/data/sample-runs/reporting-region-move.json";
import type { RunEvent } from "./types";

const RUNS: Record<string, RunEvent[]> = {
  "auth-v1-sunset": authV1 as RunEvent[],
  "reporting-region-move": reportingRegion as RunEvent[],
  "email-vendor-swap": emailVendor as RunEvent[],
};

export function getSampleRun(scenarioId: string | undefined): RunEvent[] {
  return RUNS[scenarioId ?? ""] ?? RUNS["auth-v1-sunset"];
}
