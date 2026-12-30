import { expect, it } from "vitest";
import { err, ok } from "@bstudio/domain-core";
import { validateStructure } from "@bstudio/domain-core/structure";
import { networkError } from "@bstudio/web-client";
import { frozen } from "../../../app/testModules.ts";
import { h2Structure, starterFlow, starterH2 } from "./starter.ts";

it("places the nuclei at -0.37 and +0.37 angstrom in bohr", () => {
  expect(h2Structure.atoms.map((a) => a.xyz_bohr[2])).toEqual([-0.37 / 0.529177210903, 0.37 / 0.529177210903]);
  expect([h2Structure.charge, h2Structure.multiplicity]).toEqual([0, 1]);
  expect(validateStructure(frozen(h2Structure))).toEqual([]);
});

it("holds the Q2 settings", () => {
  expect(starterH2).toEqual({
    basis: "sto-3g", energyTol: "1e-10", rmsTol: "1e-8", residualTol: "1e-8", maxIterations: "100", damping: "0",
    screening: "0", overlapThreshold: "1e-8", seed: "1", diis: false, provider: "dense",
  });
});

it("creates the project, the structure and the draft, in that order", () => {
  const project = ok({ id: "p" });
  const structure = ok({ id: "s" });
  expect(starterFlow([])).toEqual({
    effect: { call: "createProject", args: [{ name: expect.stringMatching(/^The hydrogen molecule, \d/), edition: "quantum" }] },
  });
  expect(starterFlow([project])).toEqual({
    effect: { call: "createStructure", args: ["p", { source: "inline", structure: h2Structure, parentId: null }] },
  });
  expect(starterFlow([project, structure])).toEqual({
    effect: {
      call: "putDraft",
      args: ["p", { structure: null, recipe: { baseRevisionId: null, value: { ...starterH2, structureId: "s" } } }, { ifMatch: 0 }],
    },
  });
  expect(starterFlow([project, structure, ok({})])).toEqual({ done: { to: "/quantum/projects/p/experiments/new" } });
});

it("ends at the first error with no further call", () => {
  expect(starterFlow([err(networkError())])).toEqual({ error: networkError() });
  expect(starterFlow([ok({ id: "p" }), err(networkError())])).toEqual({ error: networkError() });
});
