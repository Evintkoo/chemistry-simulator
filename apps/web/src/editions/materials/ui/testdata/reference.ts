import type { ReferencePanelProps } from "@bstudio/contracts";

const entry = {
  datasetVersion: "lj-nist/1", measured: 1e-9, tolerance: 1e-6, status: "pass" as const,
  inputSha256: "ab".repeat(32), engineDigest: "sha256:aa", citation: "lj-nist/1", current: true,
};

export const entries: ReferencePanelProps["entries"] = [
  { ...entry, gate: "M-G05" },
  { ...entry, gate: "M-G06", status: "fail", measured: 1e-3 },
  { ...entry, gate: "M-G07", status: "not_run", measured: null },
];
