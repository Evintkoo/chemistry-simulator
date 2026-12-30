import { expect, it } from "vitest";
import { pointLabel } from "./studyPanel.ts";

it("names a point by its label keys", () => {
  expect(pointLabel({ temperature: 1, density: 0.8, seed: 11 })).toBe("T=1, density=0.8, seed=11");
  expect([pointLabel({ vacancy: 0 }), pointLabel({ vacancy: 1 })]).toEqual(["Pristine", "Vacancy"]);
});
