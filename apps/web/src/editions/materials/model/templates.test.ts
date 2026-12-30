import { expect, it } from "vitest";
import { starterMc, starterNve, starterRelax, templates } from "./templates.ts";

it("has one starter per ensemble, all within the shipped memory limit", () => {
  expect(templates).toEqual({ nve: starterNve, mc: starterMc, relax: starterRelax });
  for (const [ensemble, raw] of Object.entries(templates)) {
    expect(raw.ensemble).toBe(ensemble);
    expect([raw.memoryMib, raw.cutoff, raw.cutoffMode, raw.seed]).toEqual(["1024", "2.5", "force_shift", "1"]);
  }
});
