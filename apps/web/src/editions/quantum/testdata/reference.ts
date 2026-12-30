import type { ReferencePanelProps } from "@bstudio/contracts";

const row = {
  gate: "Q-G07", datasetVersion: "pyscf/h2-sto3g", measured: 3e-9, tolerance: 1e-7, status: "pass" as const,
  inputSha256: "0".repeat(64), engineDigest: "sha256:q", citation: "PySCF", current: true,
};

export const entries: ReferencePanelProps["entries"] = [
  row,
  { ...row, datasetVersion: "pyscf/h2o-sto3g", status: "fail", measured: 1e-6 },
  { ...row, datasetVersion: "pyscf/nh3", status: "not_run", measured: null },
];
