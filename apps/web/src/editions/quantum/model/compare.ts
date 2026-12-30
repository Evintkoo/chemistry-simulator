// Rows of a quantum comparison: each energy beside the model it belongs to.
import type { ComparisonResponse } from "@bstudio/contracts";

export type CompareRow = {
  attemptId: string; basis: string; basisVersion: string; method: string; eTotal: number | null; units: string;
};

export function compareRows(c: ComparisonResponse, configs: ReadonlyMap<string, Record<string, unknown>>): CompareRow[] {
  return c.series.map(({ attemptId, summary }) => {
    const config = configs.get(attemptId) as { basis?: { name: string; version: string }; method?: string } | undefined;
    return {
      attemptId,
      basis: config?.basis?.name ?? "",
      basisVersion: config?.basis?.version ?? "",
      method: config?.method ?? "",
      eTotal: summary.e_total?.value ?? null,
      units: summary.e_total?.units ?? "hartree",
    };
  });
}

export function modelsDiffer(c: ComparisonResponse): boolean {
  return c.differences.some(({ path }) => /^\/(basis|method)(\/|$)/.test(path));
}
