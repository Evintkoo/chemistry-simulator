import type { CompareViewProps } from "../../model/compare.ts";

export const model: CompareViewProps = {
  runs: ["a", "b"],
  summary: [{ name: "temperature_mean", unit: "epsilon/k_B", values: [1.19, null] }],
  differences: [{ path: "/sampler/dt", values: ["0.002", "0.004"] }],
  rdf: { kind: "not_computed" },
  thermo: [],
};
