import { connection } from "next/server";
import { Suspense } from "react";
import { ChangeImpactApp } from "@/components/change-impact-app";
import { Badge } from "@/components/ui/badge";
import { isLiveMode } from "@/lib/llm";
import { SCENARIOS } from "@/lib/scenarios";

async function ModeBadge() {
  await connection();
  const live = isLiveMode();
  return (
    <Badge variant="outline" className={live ? "border-emerald-500/40 text-emerald-300" : "border-sky-500/40 text-sky-300"}>
      {live ? "Live agents · Claude via LiteLLM" : "Mock mode · no API key"}
    </Badge>
  );
}

export default function Home() {
  return (
    <main className="flex-1">
      <ChangeImpactApp
        scenarios={SCENARIOS}
        modeBadge={
          <Suspense fallback={<Badge variant="outline">Checking agent mode…</Badge>}>
            <ModeBadge />
          </Suspense>
        }
      />
      <footer className="border-t py-6 text-center text-xs text-muted-foreground">
        Blast Radius · SSI Agent-A-Thon 2026 · Demo data is fictional. Output is a draft for human review.
      </footer>
    </main>
  );
}
