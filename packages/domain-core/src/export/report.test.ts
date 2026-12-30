import { expect, it } from "vitest";
import { methodLine, replayInputLine } from "./report.ts";

const model = { kind: "lj_12_6", cutoff_mode: "force_shift", cutoff: 2.5 };

it("names the method of each kind of recipe", () => {
  expect(methodLine({ method: "rhf", basis: { name: "sto-3g" }, integrals: { provider: "packed" } }))
    .toBe("rhf, basis sto-3g, packed integrals");
  expect(methodLine({ action: "md", model, sampler: { kind: "nve" } })).toBe("lj_12_6, force_shift, cutoff 2.5; nve");
  expect(methodLine({ action: "analyze", model, definition: { kind: "rdf" } })).toBe("lj_12_6, force_shift, cutoff 2.5; rdf analysis");
  expect(methodLine({ action: "lj_pair", model: { cutoff_mode: "truncate", cutoff: 3 } })).toBe("truncate, cutoff 3; lj_pair");
});

it("names the source run and hash of an input and how to get its files", () => {
  const sha = "e".repeat(64);
  expect(replayInputLine("scf", "a1", sha, true))
    .toBe(`- inputs/scf/: run a1, manifest.json sha256 ${sha}; it is in this package under attempt-a1/.`);
  expect(replayInputLine("run", "a2", sha, false)).toBe(
    `- inputs/run/: run a2, manifest.json sha256 ${sha}; export it by selecting run a2 in the export dialog, ` +
      `or POST /api/v1/exports {"attemptIds":["a2"]}; its files are then under attempt-a2/.`,
  );
  expect(replayInputLine("run", "a3", null, false)).toBe("- inputs/run/: run a3, which has been purged; it cannot be exported any more.");
});
