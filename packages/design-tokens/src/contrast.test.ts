import { expect, test } from "vitest";
import { contrastRatio, controlPairs, stagePairs, textPairs } from "./contrast.ts";
import { tokens } from "./index.ts";

const bySurface = (colors: readonly string[]) =>
  colors.flatMap((color) =>
    ["light", "dark"].flatMap((theme) => ["canvas", "raised"].map((surface) => `${color} on ${surface} (${theme})`)),
  );

const TEXT_PAIR_NAMES = [
  ...bySurface([
    "ink",
    "inkMuted",
    "success",
    "warning",
    "danger",
    "info",
    "accent materials",
    "accent quantum",
  ]),
  "onAccent on accent materials (light)",
  "onAccent on accent materials (dark)",
  "onAccent on accent quantum (light)",
  "onAccent on accent quantum (dark)",
  "onAccentFill on fill materials (light)",
  "onAccentFill on fill materials (dark)",
  "onAccentFill on fill quantum (light)",
  "onAccentFill on fill quantum (dark)",
].sort();

const CONTROL_PAIR_NAMES = bySurface([
  "borderStrong",
  "focus materials",
  "focus quantum",
  "orbital positive",
  "orbital negative",
]).sort();

test("contrast ratio of black on white", () => {
  expect(contrastRatio("#000000", "#FFFFFF")).toBeCloseTo(21, 5);
});

test("every pair is listed", () => {
  expect(TEXT_PAIR_NAMES).toHaveLength(40);
  expect(CONTROL_PAIR_NAMES).toHaveLength(20);
  expect(textPairs(tokens).map((p) => p.name).sort()).toEqual(TEXT_PAIR_NAMES);
  expect(controlPairs(tokens).map((p) => p.name).sort()).toEqual(CONTROL_PAIR_NAMES);
});

test("text reaches 4.5:1 and controls reach 3:1", () => {
  for (const p of textPairs(tokens)) expect(contrastRatio(p.fg, p.bg), p.name).toBeGreaterThanOrEqual(4.5);
  for (const p of controlPairs(tokens)) expect(contrastRatio(p.fg, p.bg), p.name).toBeGreaterThanOrEqual(3);
});

test("the dark stage is as legible as the page", () => {
  for (const p of stagePairs(tokens).text) expect(contrastRatio(p.fg, p.bg), p.name).toBeGreaterThanOrEqual(4.5);
  for (const p of stagePairs(tokens).controls) expect(contrastRatio(p.fg, p.bg), p.name).toBeGreaterThanOrEqual(3);
});
