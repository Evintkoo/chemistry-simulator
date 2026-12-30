import type { ComparisonResponse, SeriesTable, ValidityState } from "@bstudio/contracts";
import { unitText } from "../../../app/units.ts";
import { worstValidity } from "../../../features/results/model/viewModels.ts";

/** `attemptId` is the run the figure is filed under: its own run, or the first of an overlay. */
export type RdfFigure = {
  readonly attemptId: string;
  readonly title: string;
  readonly table: SeriesTable;
  readonly validity: ValidityState;
  readonly reason: string | null;
};

/** The RDF of one run and the worst validity of the run and its analysis. */
export type RunRdf = { readonly table: SeriesTable; readonly validity: ValidityState };

export type CompareViewProps = {
  readonly runs: readonly string[];
  readonly summary: readonly { readonly name: string; readonly unit: string; readonly values: readonly (number | null)[] }[];
  readonly differences: readonly { readonly path: string; readonly values: readonly string[] }[];
  /** One overlaid table when every run has the same bins, else one table per run. */
  readonly rdf: { readonly kind: "ready"; readonly tables: readonly RdfFigure[] } | { readonly kind: "not_computed" };
  /** One chart per run, so that a move axis and a time-step axis are never the same axis. */
  readonly thermo: readonly { readonly attemptId: string; readonly table: SeriesTable }[];
};

const same = (a: ArrayLike<number | null>, b: ArrayLike<number | null>) =>
  a.length === b.length && Array.from(a).every((v, i) => v === b[i]);

function overlay(runs: readonly string[], rdf: ReadonlyMap<string, RunRdf>): CompareViewProps["rdf"] {
  const curves = runs.flatMap((id) => {
    const got = rdf.get(id);
    return got ? [{ id, ...got, x: got.table.x, g: { ...got.table.y[0]!, id: `g ${id}`, label: `g, run ${id}` } }] : [];
  });
  const first = curves[0];
  if (first === undefined || curves.length !== runs.length) return { kind: "not_computed" };
  const figure = (title: string, of: typeof curves, x: SeriesTable["x"]): RdfFigure => ({
    attemptId: of[0]!.id, title, table: { x, y: of.map((c) => c.g) },
    ...worstValidity(of.map((c) => ({ name: `The g(r) of run ${c.id}`, validity: c.validity }))),
  });
  return curves.every((c) => same(c.x.values, first.x.values))
    ? { kind: "ready", tables: [figure("g(r)", curves, first.x)] }
    : { kind: "ready", tables: curves.map((c) => figure(`g(r), run ${c.id}`, [c], c.x)) };
}

/** Both maps are keyed by run attempt id. */
export function compareModel(
  c: ComparisonResponse,
  thermo: ReadonlyMap<string, SeriesTable>,
  rdf: ReadonlyMap<string, RunRdf>,
): CompareViewProps {
  const runs = c.series.map((s) => s.attemptId);
  const names = [...new Set(c.series.flatMap((s) => Object.keys(s.summary)))];
  return {
    runs,
    summary: names.map((name) => ({
      name,
      unit: unitText(c.series.map((s) => s.summary[name]?.units).find((u) => u !== undefined) ?? ""),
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
