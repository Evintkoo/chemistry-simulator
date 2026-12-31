import { expect, it } from "vitest";
import { unfinished } from "./unfinished.ts";

const run = { temperature: "1.4", steps: "20000", ensemble: "nve" };
const draft = (value: object | null) => ({ projectId: "p", rowVersion: 1, updatedAt: null, structure: null, recipe: value && { baseRevisionId: "s", value } });

it("offers the saved settings that differ from the run on screen", () => {
  expect(unfinished(draft({ temperature: "2", steps: "20000" }), run)).toEqual({ temperature: "2", steps: "20000", ensemble: "nve" });
});

it("offers nothing when there is no draft or it says the same", () => {
  expect(unfinished(undefined, run)).toBeNull();
  expect(unfinished(draft(null), run)).toBeNull();
  expect(unfinished(draft({ temperature: "1.40", steps: "20000" }), run)).toBeNull();
  // Fields this panel does not hold, such as the molecule's revision, are not settings of the run.
  expect(unfinished(draft({ structureId: "x" }), run)).toBeNull();
});
