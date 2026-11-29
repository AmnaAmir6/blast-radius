import scenarios from "@/data/scenarios.json";

export interface Scenario {
  id: string;
  title: string;
  tagline: string;
  text: string;
}

export const SCENARIOS = scenarios as Scenario[];

export function getScenario(id: string | undefined): Scenario | undefined {
  return SCENARIOS.find((s) => s.id === id);
}
