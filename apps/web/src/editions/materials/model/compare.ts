import type { ComparisonResponse, SeriesTable } from "@bstudio/contracts";

export type CompareViewProps = {
  readonly runs: readonly string[];
  readonly summary: readonly { readonly name: string; readonly unit: string; readonly values: readonly (number | null)[] }[];
  readonly differences: readonly { readonly path: string; readonly values: readonly string[] }[];
  /** One overlaid table when every run has the same bins, else one table per run. */
  readonly rdf: { readonly kind: "ready"; readonly tables: readonly SeriesTable[] } | { readonly kind: "not_computed" };
  /** One chart per run, so that a move axis and a time-step axis are never the same axis. */
  readonly thermo: readonly { readonly attemptId: string; readonly table: SeriesTable }[];
};

const same = (a: ArrayLike<number | null>, b: ArrayLike<number | null>) =>
  a.length === b.length && Array.from(a).every((v, i) => v === b[i]);

function overlay(runs: readonly string[], rdf: readonly (SeriesTable | null)[]): CompareViewProps["rdf"] {
  if (rdf.length !== runs.length || !rdf.every((t): t is SeriesTable => t !== null)) return { kind: "not_computed" };
  const curves = rdf.map((t, i) => ({ x: t.x, g: { ...t.y[0]!, id: `g ${runs[i]}`, label: `g, run ${runs[i]}` } }));
  const first = curves[0];
  if (first === undefined) return { kind: "not_computed" };
  return curves.every((c) => same(c.x.values, first.x.values))
    ? { kind: "ready", tables: [{ x: first.x, y: curves.map((c) => c.g) }] }
    : { kind: "ready", tables: curves.map((c) => ({ x: c.x, y: [c.g] })) };
}

/** `rdf` is in run order; a null entry is a run without an RDF analysis. */
export function compareModel(
  c: ComparisonResponse,
  thermo: ReadonlyMap<string, SeriesTable>,
  rdf: readonly (SeriesTable | null)[],
): CompareViewProps {
  const runs = c.series.map((s) => s.attemptId);
  const names = [...new Set(c.series.flatMap((s) => Object.keys(s.summary)))];
  return {
    runs,
    summary: names.map((name) => ({
      name,
      unit: c.series.map((s) => s.summary[name]?.units).find((u) => u !== undefined) ?? "",
      values: c.series.map((s) => s.summary[name]?.value ?? null),
    })),
    differences: c.differences.map((d) => ({ path: d.path, values: d.values.map((v) => JSON.stringify(v)) })),
    rdf: overlay(runs, rdf),
    thermo: runs.flatMap((attemptId) => {
      const table = thermo.get(attemptId);
      return table ? [{ attemptId, table }] : [];
    }),
  };
}
