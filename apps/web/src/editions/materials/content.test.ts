import { expect, it } from "vitest";
import { keyboardHelp, limits, tutorial } from "./content.ts";

it("states both model limits", () => {
  expect(limits).toEqual([
    "This model is a single-species Lennard-Jones model in reduced units.",
    "No claim is made about argon, ruby or any real material.",
  ]);
});

it("has a titled step for each part of the tutorial", () => {
  expect(tutorial.map((s) => s.title)).toEqual([
    "Create the starter project", "Check the structure", "Run the simulation", "Scrub the trajectory",
    "Compute the radial distribution function", "Export the run",
  ]);
  expect(tutorial.every((s) => s.body.length > 0)).toBe(true);
  expect(keyboardHelp.length).toBeGreaterThan(0);
});

it("points at the pages as they are now", () => {
  const text = tutorial.map((s) => s.body).join(" ");
  expect(text).not.toMatch(/\bDetails\b|Start page|designer page|structure page|\bproject\b/);
});
