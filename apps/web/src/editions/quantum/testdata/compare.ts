import type { CompareData } from "../model/comparePage.ts";

export const differing: CompareData = {
  rows: [
    { attemptId: "run1", basis: "sto-3g", basisVersion: "1", method: "rhf", eTotal: -1.1, units: "hartree" },
    { attemptId: "run2", basis: "6-31g", basisVersion: "1", method: "rhf", eTotal: -1.3, units: "hartree" },
  ],
  modelsDiffer: true,
  differences: [{ path: "/basis/name", values: ["sto-3g", "6-31g"] }],
  limitations: ["Gas phase."],
};
