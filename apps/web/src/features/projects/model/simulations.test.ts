import { expect, it } from "vitest";
import { attemptCancelled, projectDetail } from "../../../../../../tests/web/fixtures.ts";
import { dayOf, freeName, isProblem, isRunning, setupLine } from "./simulations.ts";

it("sorts a time into today, yesterday or earlier by the local calendar", () => {
  const now = new Date(2026, 11, 31, 9, 0);
  expect(dayOf(new Date(2026, 11, 31, 0, 1).toISOString(), now)).toBe("Today");
  expect(dayOf(new Date(2026, 11, 30, 23, 59).toISOString(), now)).toBe("Yesterday");
  expect(dayOf(new Date(2026, 11, 29, 23, 59).toISOString(), now)).toBe("Earlier");
});

it("tells a running run from one that needs attention", () => {
  expect([isRunning(undefined), isRunning({ ...attemptCancelled, state: "queued" }), isRunning(attemptCancelled)]).toEqual([false, true, false]);
  expect([isProblem(undefined), isProblem({ ...attemptCancelled, state: "failed", validity: null }), isProblem({ ...attemptCancelled, state: "succeeded", validity: null })])
    .toEqual([false, true, false]);
});

it("writes the setup in one line from what is known", () => {
  expect(setupLine(undefined, undefined)).toBe("");
  const atoms = projectDetail.structures.at(-1)!.atomCount;
  const detail = { ...projectDetail, recipes: [{ ...projectDetail.recipes[0]!, action: "md" }] };
  expect(setupLine(detail, { action: "md", initial_temperature: 1.4 })).toBe(`Molecular dynamics · ${atoms} atoms · starts at T 1.4`);
  // Monte Carlo holds its temperature: that one is not a starting value.
  expect(setupLine(undefined, { action: "mc", sampler: { kind: "mc_nvt", temperature: 1.2 } })).toBe("Monte Carlo · T 1.2");
  expect(setupLine(detail, { action: "scf", basis: { name: "sto-3g" } })).toBe(`Electronic structure · ${atoms} atoms · STO-3G`);
  expect(setupLine({ ...detail, recipes: [], structures: [] }, undefined)).toBe("Not run yet");
  // A run's own configuration needs nothing else.
  expect(setupLine(undefined, { action: "md", structure: { atoms: { ids: [1, 2] } } })).toBe("Molecular dynamics · 2 atoms");
  expect(setupLine(undefined, { action: "scf", structure: { atoms: [{}] } })).toBe("Electronic structure · 1 atom");
});

it("numbers a name that is taken", () => {
  expect(freeName("Water", [])).toBe("Water");
  expect(freeName("Water", ["Water", "Water 2"])).toBe("Water 3");
});
