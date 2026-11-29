import templates from "@/data/task-templates.json";
import type { ChangeType } from "@/lib/types";

export function getTaskTemplate(changeType: ChangeType): string[] {
  return (templates as Record<string, string[]>)[changeType] ?? templates.other;
}
