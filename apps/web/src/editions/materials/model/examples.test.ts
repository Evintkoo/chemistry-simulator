import { expect, it } from "vitest";
import { validateRecipe } from "@bstudio/domain-core/recipe";
import { parseStructure } from "@bstudio/domain-core/structure";
import example from "../../../../../../examples/materials/two-particle.json" with { type: "json" };
import extxyz from "../../../../../../examples/materials/two-particle.extxyz?raw";

it("the two-particle example is accepted by the submit rules", () => {
  const parsed = parseStructure(new TextEncoder().encode(extxyz), { format: "extxyz", units: "lj_reduced" });
  if (!parsed.ok) throw new Error(parsed.error.message);
  const recipe = { ...example.recipe, action: "relax" as const, structureId: "s", inputs: [] };
  const checked = validateRecipe(parsed.value.structure, recipe, { actions: ["relax"], basisSets: [] }, []);
  expect(checked.ok ? [] : checked.error.issues).toEqual([]);
  expect(example.analytic.separation.value).toBe(2 ** (1 / 6));
});
