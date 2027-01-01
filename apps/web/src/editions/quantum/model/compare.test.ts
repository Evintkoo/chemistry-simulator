import { expect, it } from "vitest";
import type { ComparisonResponse } from "@bstudio/contracts";
import { frozen } from "../../../app/testModules.ts";
import { compareRows, modelsDiffer } from "./compare.ts";

const comparison = (paths: string[], summaries: Record<string, { value: number; units: string }>[]): ComparisonResponse => frozen({
  id: "c", compatible: true, differences: paths.map((path) => ({ path, values: [] })),
  series: summaries.map((summary, i) => ({ attemptId: `run${i + 1}`, artifactIds: [], summary })),
});
const configs = new Map([
  ["run1", { basis: { name: "sto-3g", version: "1" }, method: "rhf" }],
  ["run2", { basis: { name: "6-31g", version: "2" }, method: "rhf" }],
]);

it("puts each energy beside its model", () => {
  const c = comparison([], [{ e_total: { value: -1.1, units: "hartree" } }, { e_total: { value: -1.3, units: "hartree" } }]);
  expect(compareRows(c, configs)).toEqual([
    { attemptId: "run1", basis: "sto-3g", basisVersion: "1", method: "rhf", eTotal: -1.1, units: "hartree" },
    { attemptId: "run2", basis: "6-31g", basisVersion: "2", method: "rhf", eTotal: -1.3, units: "hartree" },
  ]);
  expect(compareRows(comparison([], [{}]), configs)[0]!.eTotal).toBeNull();
});

it.each([["/basis/sha256", true], ["/method", true], ["/seed", false], ["/basis_x", false]])("%s: models differ %s", (path, expected) => {
  expect(modelsDiffer(comparison([path], []))).toBe(expected);
});

it("leaves empty what a run without a stored config cannot say", () => {
  expect(compareRows(comparison([], [{}]), new Map())).toMatchObject([{ basis: "", basisVersion: "", method: "", eTotal: null, units: "hartree" }]);
});
