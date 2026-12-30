import { MAX_COMPARED_RUNS } from "../../../app/search.ts";

export function toggleRun(selected: readonly string[], id: string): string[] {
  if (selected.includes(id)) return selected.filter((s) => s !== id);
  return selected.length < MAX_COMPARED_RUNS ? [...selected, id] : [...selected];
}

export function canCompare(selected: readonly string[]): boolean {
  return selected.length >= 2 && selected.length <= MAX_COMPARED_RUNS;
}
