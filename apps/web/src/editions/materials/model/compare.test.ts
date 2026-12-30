import { expect, it } from "vitest";
import type { SeriesTable } from "@bstudio/contracts";
import { comparison } from "../../../../../../tests/web/fixtures.ts";
import { compareModel } from "./compare.ts";

const [a, b] = comparison.series.map((s) => s.attemptId) as [string, string];
const rdf = (r: number[], g: number[]): SeriesTable =>
  ({ x: { id: "r", label: "r", unit: "sigma", values: r }, y: [{ id: "g", label: "g", unit: "1", values: g }] });
const thermo = (x: "step" | "move"): SeriesTable =>
  ({ x: { id: x, label: x, unit: x === "move" ? "moves" : "1", values: [1] }, y: [] });

it("overlays two RDF tables, each labelled with its run, in run order", () => {
  const model = compareModel(comparison, new Map(), [rdf([1, 2], [0.5, 1.5]), rdf([1, 2], [0.7, 1.1])]);
  expect(model.rdf).toEqual({ kind: "ready", tables: [{ x: rdf([1, 2], []).x, y: [
    { id: `g ${a}`, label: `g, run ${a}`, unit: "1", values: [0.5, 1.5] },
    { id: `g ${b}`, label: `g, run ${b}`, unit: "1", values: [0.7, 1.1] },
  ] }] });
});

it("keeps runs with different bins on their own axis", () => {
  const model = compareModel(comparison, new Map(), [rdf([1, 2], [1, 1]), rdf([1.5, 3], [2, 2])]);
  expect(model.rdf.kind === "ready" && model.rdf.tables.map((t) => t.x.values)).toEqual([[1, 2], [1.5, 3]]);
});

it("says not computed when a run has no RDF", () => {
  for (const tables of [[], [rdf([1], [1]), null], [rdf([1], [1])]]) {
    expect(compareModel(comparison, new Map(), tables).rdf).toEqual({ kind: "not_computed" });
  }
});

it("lists summaries with units and the differences as literal rows", () => {
  const model = compareModel(comparison, new Map(), []);
  expect(model.summary).toEqual([{ name: "temperature_mean", unit: "epsilon/kB", values: [1.19, 1.21] }]);
  expect(model.differences).toEqual([{ path: "/sampler/dt", values: ["0.002", "0.004"] }]);
});

it("never puts an MC and an MD table on one x axis", () => {
  const model = compareModel(comparison, new Map([[a, thermo("step")], [b, thermo("move")]]), []);
  expect(model.thermo.map((t) => [t.attemptId, t.table.x.id])).toEqual([[a, "step"], [b, "move"]]);
});
