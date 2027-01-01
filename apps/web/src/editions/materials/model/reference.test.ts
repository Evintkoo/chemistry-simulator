import { expect, it } from "vitest";
import type { ReferenceRow } from "@bstudio/contracts";
import { referenceEntries } from "./reference.ts";

const row = (gate: string, engineDigest: string, status: ReferenceRow["status"] = "pass"): ReferenceRow =>
  Object.freeze({ gate, datasetVersion: "v1", measured: 1, tolerance: 2, status, inputSha256: "ab", engineDigest, citation: "v1" });

it("keeps only the materials rows and marks the worker they were measured on", () => {
  const rows = [row("M-G05", "sha256:a"), row("Q-G01", "sha256:a"), row("M-G06", "sha256:b")];
  expect(referenceEntries(rows, "materials", "sha256:a").map((e) => [e.gate, e.current])).toEqual([["M-G05", true], ["M-G06", false]]);
});

it("gives nothing for no rows and keeps a not_run status", () => {
  expect(referenceEntries([], "materials", "sha256:a")).toEqual([]);
  expect(referenceEntries([row("M-G05", "sha256:a", "not_run")], "materials", "sha256:a")[0]?.status).toBe("not_run");
});

it("keeps only the quantum rows for the other edition", () => {
  expect(referenceEntries([row("M-G05", "a"), row("Q-G01", "a")], "quantum", "a").map((e) => e.gate)).toEqual(["Q-G01"]);
});
