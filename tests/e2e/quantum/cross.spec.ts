// Assertions that need the views of two groups: a run's validity and the references against the actions they block.
import { expect, test } from "@playwright/test";
import { setReferences } from "../../integration/helpers/stack.ts";
import { example, seedMolecule } from "./support/helpers.ts";
import { loadReferences, referenceRows } from "./support/references.ts";
import { H2, scfRun } from "./support/runs.ts";

test("T-Q-D05 cross: a run that did not converge offers no field", async ({ page }) => {
  const run = await scfRun(H2, { maxIterations: "1" }, "nonconverged");
  await page.goto(`/quantum/runs/${run.attemptId}?view=fields`);
  await expect(page.getByRole("button", { name: "Compute field" })).toHaveAttribute("aria-disabled", "true");
  // Both the form and the field view say why.
  await expect(page.getByText("Fields need a converged, accepted SCF run").first()).toBeVisible();
});

test("T-Q-D07 cross: a failed reference disables Submit @dev-stack", async ({ page }) => {
  const made = await seedMolecule(example("h2.xyz"), "angstrom");
  try {
    await loadReferences(await referenceRows({ alter: "h2-sto3g" }));
    await page.goto(`/quantum/projects/${made.projectId}/experiments/new`);
    const submit = page.getByRole("button", { name: "Run live" });
    await expect(submit).toHaveAttribute("aria-disabled", "true");
    await expect(page.getByText("Reference check failed for this worker")).toBeVisible();
    await loadReferences(await referenceRows({}));
    await page.reload();
    await submit.click();
    await expect(page).toHaveURL(/\/quantum\/runs\//);
  } finally {
    await setReferences(null);
  }
});
