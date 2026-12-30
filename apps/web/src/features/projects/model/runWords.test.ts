import { expect, it } from "vitest";
import type { ResultManifest } from "@bstudio/contracts";
import { actionWords, keyResults } from "./runWords.ts";

it("names actions in plain words and keeps unknown ones", () => {
  expect(actionWords("md")).toBe("Molecular dynamics");
  expect(actionWords("other")).toBe("other");
});

it("picks the key numbers in order of interest", () => {
  const summary = {
    n_ao: { value: 2, units: "1" }, iterations: { value: 9, units: "1" }, e_total: { value: -1.1, units: "hartree" },
    trace_columns: ["step"],
  };
  expect(keyResults({ summary } as unknown as ResultManifest)).toEqual([
    { label: "Total energy", value: -1.1, unit: "hartree" },
    { label: "Iterations", value: 9, unit: "1" },
  ]);
  expect(keyResults(null)).toEqual([]);
});
