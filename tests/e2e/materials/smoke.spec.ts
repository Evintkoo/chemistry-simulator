// The instrument itself: the database read and the `shown` guard.
import { expect, test } from "@playwright/test";
import { newProject } from "../../integration/helpers/api.ts";
import { raw, seedStructure, shown } from "./world.ts";

test("a seeded structure is read back from the database with 256 ids", async () => {
  const project = await newProject("materials");
  const structure = await raw.structure(await seedStructure(project.id));
  expect((structure as { atoms: { ids: number[] } }).atoms.ids).toEqual(Array.from({ length: 256 }, (_, i) => i + 1));
});

test("shown refuses a value without a unit", async ({ page }) => {
  await page.setContent('<main><div><p>Accepted</p><p data-value="1.5" id="bare">1.5</p><p data-value="1.5" id="good">1.5 ε</p></div></main>');
  await expect(shown(page.locator("#bare"))).rejects.toThrow(/no unit/);
  expect(await shown(page.locator("#good"))).toBe(1.5);
});
