import { expect, it } from "vitest";
import type { SeriesTable } from "@bstudio/contracts";
import { comparison } from "../../../../../../tests/web/fixtures.ts";
import { compareModel, type RunRdf } from "./compare.ts";

const [a, b] = comparison.series.map((s) => s.attemptId) as [string, string];
const rdf = (r: number[], g: number[]): SeriesTable =>
  ({ x: { id: "r", label: "r", unit: "σ", values: r }, y: [{ id: "g", label: "g", unit: "1", values: g }] });
const analyses = (...tables: (SeriesTable | null)[]) => new Map<string, RunRdf>(tables.flatMap((table, i) =>
  (table ? [[[a, b][i]!, { table, validity: "accepted" }] as [string, RunRdf]] : [])).reverse());
it("overlays two RDF tables, each labelled with its run, in run order", () => {
  const model = compareModel(comparison, new Map(), analyses(rdf([1, 2], [0.5, 1.5]), rdf([1, 2], [0.7, 1.1])), ["A", "B"]);
  expect(model.rdf).toEqual({ kind: "ready", tables: [{ attemptId: a, title: "g(r)", validity: "accepted", reason: null, table: {
    x: rdf([1, 2], []).x, y: [
      { id: `g ${a}`, label: "g, run A", unit: "1", values: [0.5, 1.5] },
      { id: `g ${b}`, label: "g, run B", unit: "1", values: [0.7, 1.1] },
    ] } }] });
});

it("keeps runs with different bins on their own axis", () => {
  const model = compareModel(comparison, new Map(), analyses(rdf([1, 2], [1, 1]), rdf([1.5, 3], [2, 2])), ["A", "B"]);
  expect(model.rdf.kind === "ready" && model.rdf.tables.map((t) => [t.attemptId, t.title, t.table.x.values]))
    .toEqual([[a, "g(r), run A", [1, 2]], [b, "g(r), run B", [1.5, 3]]]);
});

it("says not computed when a run has no RDF", () => {
  for (const tables of [[], [rdf([1], [1]), null], [null, rdf([1], [1])]]) {
    expect(compareModel(comparison, new Map(), analyses(...tables), ["A", "B"]).rdf).toEqual({ kind: "not_computed" });
  }
});

it("gives an overlay the worst validity of its curves, and names the run", () => {
  const rdfs = analyses(rdf([1], [1]), rdf([1], [2]));
  rdfs.set(b, { table: rdf([1], [2]), validity: "partial" });
  const model = compareModel(comparison, new Map(), rdfs, ["A", "B"]);
  expect(model.rdf.kind === "ready" && [model.rdf.tables[0]!.validity, model.rdf.tables[0]!.reason])
    .toEqual(["partial", "The g(r) of run B is partial."]);
});

const curve = (x: "step" | "move", values: number[]): SeriesTable =>
  ({ x: { id: x, label: x, unit: "1", values: [1, 2] }, y: [{ id: "temperature", label: "Temperature", unit: "1", values }] });

it("overlays each quantity of runs on the same axis in one chart", () => {
  const model = compareModel(comparison, new Map([[a, curve("step", [1, 1])], [b, curve("step", [2, 2])]]), new Map(), ["A", "B"]);
  expect(model.thermo.map((t) => [t.title, t.table.y.map((c) => c.label)]))
    .toEqual([["Temperature", ["Temperature, run A", "Temperature, run B"]]]);
});

it("never puts an MC and an MD table on one x axis", () => {
  const model = compareModel(comparison, new Map([[a, curve("step", [1, 1])], [b, curve("move", [2, 2])]]), new Map(), ["A", "B"]);
  expect(model.thermo.map((t) => [t.title, t.table.x.id])).toEqual([["Temperature, run A", "step"], ["Temperature, run B", "move"]]);
});

it("names nothing for a curve of a run that is not compared", () => {
  const model = compareModel(comparison, new Map([["elsewhere", curve("step", [1, 1])]]), new Map(), ["A", "B"]);
  expect(model.thermo.flatMap((t) => t.table.y.map((c) => c.label)).join()).not.toContain("run A");
});

it("draws a run that has no name", () => {
  const model = compareModel(comparison, new Map(), analyses(rdf([1], [1]), rdf([2], [1])), []);
  expect(model.rdf.kind === "ready" && model.rdf.tables.map((t) => t.title)).toEqual(["g(r), run ", "g(r), run "]);
});
