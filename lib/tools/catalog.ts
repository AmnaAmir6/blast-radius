import catalogData from "@/data/catalog.json";
import type { ToolDef } from "@/lib/llm";
import type { CatalogSystem } from "@/lib/types";

export const catalog = catalogData.systems as CatalogSystem[];
const byId = new Map(catalog.map((s) => [s.id, s]));

export function getSystem(id: string): CatalogSystem | undefined {
  return byId.get(id);
}

export function searchCatalog(query: string): CatalogSystem[] {
  const q = query.toLowerCase().trim();
  if (!q) return [];
  const words = q.split(/[^a-z0-9]+/).filter((w) => w.length > 2);
  const scored = catalog
    .map((s) => {
      const hay = [s.id, s.name, s.team, ...s.tags].join(" ").toLowerCase();
      let score = 0;
      if (s.tags.some((t) => t === q) || s.id === q) score += 5;
      if (hay.includes(q)) score += 3;
      for (const w of words) if (hay.includes(w)) score += 1;
      return { s, score };
    })
    .filter((x) => x.score >= 2)
    .sort((a, b) => b.score - a.score);
  return scored.slice(0, 6).map((x) => x.s);
}

/** Systems that depend on `id`, directly or transitively (up to `depth` hops). */
export function getDependents(id: string, depth = 2): { system: CatalogSystem; hops: number }[] {
  const out: { system: CatalogSystem; hops: number }[] = [];
  const seen = new Set([id]);
  let frontier = [id];
  for (let hop = 1; hop <= depth; hop++) {
    const next: string[] = [];
    for (const s of catalog) {
      if (seen.has(s.id)) continue;
      if (s.dependsOn.some((d) => frontier.includes(d))) {
        seen.add(s.id);
        next.push(s.id);
        out.push({ system: s, hops: hop });
      }
    }
    frontier = next;
  }
  return out;
}

export const catalogTools: ToolDef[] = [
  {
    name: "search_catalog",
    description:
      "Search the company service catalog by keyword (system name, technology, capability). Returns matching systems with team, tier and tags.",
    parameters: {
      type: "object",
      properties: { query: { type: "string", description: "Keyword or short phrase" } },
      required: ["query"],
    },
  },
  {
    name: "get_dependents",
    description:
      "Given a system id, return the systems that depend on it (downstream blast radius, up to 2 hops).",
    parameters: {
      type: "object",
      properties: { system_id: { type: "string" } },
      required: ["system_id"],
    },
  },
];

export function describe(s: CatalogSystem): string {
  return `${s.id} | ${s.name} | team=${s.team} | tier=${s.tier} | customerFacing=${s.customerFacing} | data=${s.dataClass}`;
}
