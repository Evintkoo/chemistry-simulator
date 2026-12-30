import { expect, it } from "vitest";
import type { ReferenceRow } from "@bstudio/contracts";
import { frozen } from "../../../app/testModules.ts";
import { referenceEntries } from "./reference.ts";

const row: ReferenceRow = {
  gate: "Q-G07", datasetVersion: "pyscf/h2", measured: 0, tolerance: 1e-7, status: "pass", inputSha256: "i", engineDigest: "sha256:a", citation: "c",
};
const rows = frozen([row, { ...row, gate: "M-G01" }, { ...row, engineDigest: "sha256:b" }, { ...row, status: "not_run" as const, measured: null }]);

it("keeps quantum rows, marks another binary and keeps not run", () => {
  expect(referenceEntries(rows, "sha256:a").map((r) => [r.gate, r.current, r.status])).toEqual([
    ["Q-G07", true, "pass"], ["Q-G07", false, "pass"], ["Q-G07", true, "not_run"],
  ]);
});
