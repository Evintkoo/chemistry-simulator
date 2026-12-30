import { expect, it } from "vitest";
import * as shaders from "./shaders.ts";

const varyings = (source: string) => [...source.matchAll(/varying \w+ (\w+);/g)].map((m) => m[1]).sort();

// Compiling is checked by engine.test.tsx; this catches a stage that reads what the other does not write.
it.each([
  ["SPHERE_VERTEX", "SPHERE_FRAGMENT"], ["BOND_VERTEX", "BOND_FRAGMENT"], ["SURFACE_VERTEX", "SURFACE_FRAGMENT"],
  ["SCREEN_VERTEX", "OCCLUSION_FRAGMENT"], ["SCREEN_VERTEX", "COMPOSITE_FRAGMENT"], ["CELL_VERTEX", "CELL_FRAGMENT"],
] as const)("%s and %s share their varyings", (vertex, fragment) => {
  expect(varyings(shaders[fragment])).toEqual(varyings(shaders[vertex]));
});
