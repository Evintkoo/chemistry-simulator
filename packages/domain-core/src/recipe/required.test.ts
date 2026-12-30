import { expect, it } from "vitest";
import { requiredArtifacts } from "./required.ts";

it.each<[string, string | undefined, string[]]>([
  ["md", undefined, ["thermo.bsar", "positions.bsar", "images.bsar", "steps.bsar", "checkpoint.bin", "diagnostics.jsonl", "velocities_final.bsar"]],
  ["mc", undefined, ["thermo.bsar", "positions.bsar", "images.bsar", "steps.bsar", "checkpoint.bin", "diagnostics.jsonl"]],
  ["relax", undefined, ["relax_trace.bsar", "positions.bsar", "ids.bsar", "diagnostics.jsonl"]],
  ["analyze", "rdf", ["rdf.bsar"]],
  ["analyze", "msd", ["msd.bsar"]],
  ["analyze", "vacancy_formation", []],
  ["scf", undefined, ["scf_trace.bsar", "coefficients.bsar", "orbital_energies.bsar", "density.bsar", "overlap.bsar", "diagnostics.jsonl"]],
  ["field", undefined, ["field.bsar"]],
  ["probe", undefined, []],
])("requiredArtifacts(%s, %s)", (action, kind, files) => {
  expect(requiredArtifacts(action, kind)).toEqual(files);
});
