// Q-D07: the reference page shows loaded results for the running worker, and a failing one blocks it.
import { expect, test, type Page } from "@playwright/test";
import { api } from "../../integration/helpers/api.ts";
import { setReferences } from "../../integration/helpers/stack.ts";
import { seedMolecule, example, scfParameters, DEFAULT_RAW } from "./support/helpers.ts";
import { loadReferences, referenceRows } from "./support/references.ts";

const row = (page: Page, dataset: string) => page.getByRole("row").filter({ hasText: dataset });
const makeRecipe = async () => {
  const made = await seedMolecule(example("h2.xyz"), "angstrom");
  const recipe = await api().createRecipe(made.projectId,
    { structureId: made.structureId, action: "scf", seed: 1, inputs: [], parameters: scfParameters(DEFAULT_RAW) });
  return { projectId: made.projectId, recipe };
};
const submitRecipe = async ({ projectId, recipe }: Awaited<ReturnType<typeof makeRecipe>>) => {
  if (!recipe.ok) throw new Error(recipe.error.message);
  return api().submitJob(projectId, { recipeId: recipe.value.id }, { idempotencyKey: crypto.randomUUID() });
};

/** The rows are folded away while every check passes. */
const openChecks = (page: Page) => page.locator("details", { has: page.getByText("All checks", { exact: true }) })
  .first().evaluate((d) => { (d as HTMLDetailsElement).open = true; });

test("T-Q-D07 reference @dev-stack", async ({ page }) => {
  try {
    await setReferences(null);
    await page.goto("/quantum/reference");
    await expect(page.getByText("No reference results are loaded for this worker.")).toBeVisible();

    const good = await referenceRows({});
    await loadReferences(good);
    await page.reload();
    await openChecks(page);
    for (const r of good) {
      const cells = row(page, r.datasetVersion).getByRole("cell");
      await expect(cells).toHaveText([
        r.gate, r.datasetVersion, "Passed", String(r.measured), String(r.tolerance), `${r.citation} ${r.inputSha256}`,
      ]);
    }
    await page.getByRole("button", { name: "Start tutorial" }).click();
    await expect(page).toHaveURL(/\/quantum\/projects\/[0-9a-f-]{36}\/experiments\/new$/);

    const built = await makeRecipe();
    await loadReferences(await referenceRows({ alter: "h2-sto3g" }));
    await page.goto("/quantum/reference");
    await openChecks(page);
    await expect(row(page, "h2-sto3g").getByText("Failed")).toBeVisible();
    // Neither a new recipe nor one built before the failed report can run.
    for (const refused of [(await makeRecipe()).recipe, await submitRecipe(built)]) {
      expect(refused.ok ? null : [refused.error.status, refused.error.code]).toEqual([422, "unsupported"]);
    }
    await loadReferences(good);
    expect((await submitRecipe(built)).ok).toBe(true);

    await loadReferences(good.map((r) => ({ ...r, engineDigest: `sha256:${"0".repeat(64)}` })));
    await page.goto("/quantum/reference");
    await openChecks(page);
    await expect(row(page, "h2-sto3g").getByText("Not run for this worker")).toBeVisible();
  } finally {
    await setReferences(null);
  }
});

test("T-Q-D07 reference rows built into the image @shipped", async ({ page }) => {
  await page.goto("/quantum/reference");
  await openChecks(page);
  const rows = page.getByRole("row").filter({ hasText: "Q-G07" });
  expect(await rows.count()).toBeGreaterThan(0);
  for (const r of await rows.all()) await expect(r.getByText("Passed")).toBeVisible();
});
