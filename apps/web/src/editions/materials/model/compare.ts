import { summaryLabel } from "../../../features/results/model/summary.ts";
import type { ComparisonResponse, SeriesTable, ValidityState } from "@bstudio/contracts";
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
  /** One overlaid table when every run has the same bins, else one table per run. */
  readonly rdf: { readonly kind: "ready"; readonly tables: readonly RdfFigure[] } | { readonly kind: "not_computed" };
  /** One chart per quantity with the runs overlaid; runs on different axes keep a chart each. */
  readonly thermo: readonly { readonly id: string; readonly title: string; readonly table: SeriesTable }[];
};

const same = (a: ArrayLike<number | null>, b: ArrayLike<number | null>) =>
  a.length === b.length && Array.from(a).every((v, i) => v === b[i]);

function overlay(runs: readonly string[], rdf: ReadonlyMap<string, RunRdf>, name: (id: string) => string): CompareViewProps["rdf"] {
  const curves = runs.flatMap((id) => {
    const got = rdf.get(id);
    return got ? [{ id, ...got, x: got.table.x, g: { ...got.table.y[0]!, id: `g ${id}`, label: `g, run ${name(id)}` } }] : [];
  });
  const first = curves[0];
  if (first === undefined || curves.length !== runs.length) return { kind: "not_computed" };
  const figure = (title: string, of: typeof curves, x: SeriesTable["x"]): RdfFigure => ({
    attemptId: of[0]!.id, title, table: { x, y: of.map((c) => c.g) },
    ...worstValidity(of.map((c) => ({ name: `The g(r) of run ${name(c.id)}`, validity: c.validity }))),
  });
  return curves.every((c) => same(c.x.values, first.x.values))
    ? { kind: "ready", tables: [figure("g(r)", curves, first.x)] }
    : { kind: "ready", tables: curves.map((c) => figure(`g(r), run ${name(c.id)}`, [c], c.x)) };
}

const QUANTITIES = ["potential", "temperature", "pressure"] as const;

function thermoCharts(runs: readonly string[], thermo: ReadonlyMap<string, SeriesTable>,
  name: (id: string) => string): CompareViewProps["thermo"] {
  const read = runs.flatMap((id) => {
    const table = thermo.get(id);
    return table ? [{ id, table }] : [];
  });
  return QUANTITIES.flatMap((q) => {
    const curves = read.flatMap(({ id, table }) => {
      const column = table.y.find((c) => c.id === q);
      return column ? [{ id, x: table.x, column: { ...column, id: `${q} ${id}`, label: `${summaryLabel(q)}, run ${name(id)}` } }] : [];
    });
    const first = curves[0];
    if (first === undefined) return [];
    const title = summaryLabel(q);
    return curves.every((c) => c.x.id === first.x.id && same(c.x.values, first.x.values))
      ? [{ id: q, title, table: { x: first.x, y: curves.map((c) => c.column) } }]
      : curves.map((c) => ({ id: c.column.id, title: `${title}, run ${name(c.id)}`, table: { x: c.x, y: [c.column] } }));
  });
}

/** Both maps are keyed by run attempt id; `names` follow the order of the comparison's runs. */
export function compareModel(
  c: ComparisonResponse,
  thermo: ReadonlyMap<string, SeriesTable>,
  rdf: ReadonlyMap<string, RunRdf>,
  names: readonly string[],
): CompareViewProps {
  const runs = c.series.map((s) => s.attemptId);
  const name = (id: string) => names[runs.indexOf(id)] ?? "";
  return { runs, rdf: overlay(runs, rdf, name), thermo: thermoCharts(runs, thermo, name) };
}
