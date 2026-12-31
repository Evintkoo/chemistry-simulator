import { expect, it } from "vitest";
import * as shaders from "./shaders.ts";

const varyings = (source: string, direction: "in" | "out") =>
  [...source.matchAll(new RegExp(`^(?:flat )?${direction} \\w+ (v\\w+);`, "gm"))].map((m) => m[1]);

// Compiling is checked by engine.test.tsx; this catches a stage that reads what the other does not write.
it.each([
  ["SPHERE_VERTEX", "SPHERE_FRAGMENT"], ["BOND_VERTEX", "BOND_FRAGMENT"], ["BOND_VERTEX", "BOND_SHADOW_FRAGMENT"],
  ["SURFACE_VERTEX", "SURFACE_FRAGMENT"], ["SCREEN_VERTEX", "LIGHT_FRAGMENT"], ["SCREEN_VERTEX", "CLOUD_FRAGMENT"],
  ["SCREEN_VERTEX", "VISIBILITY_FRAGMENT"], ["SCREEN_VERTEX", "FINAL_FRAGMENT"], ["RIBBON_VERTEX", "RIBBON_FRAGMENT"],
] as const)("%s provides what %s reads", (vertex, fragment) => {
  const written = varyings(shaders[vertex], "out");
  for (const read of varyings(shaders[fragment], "in")) expect(written).toContain(read);
});
