// W06-08: export a run and compare two.
import { createHash } from "node:crypto";
import { readFileSync } from "node:fs";
import { expect, test } from "@playwright/test";
import { api, newProject, settle, submit, unwrap } from "../helpers/api.ts";
import { fcc, mdParameters, seedExamples } from "../helpers/examples.ts";
import { openRun, watchPage } from "../helpers/page.ts";

test("W06-08 export and compare", async ({ page }) => {
  const { materials } = await seedExamples();
  const project = await newProject("materials", "W06-08");
  const structure = await unwrap(api().createStructure(project.id, { source: "inline", structure: fcc(4), parentId: null }));
  const other = await submit(project.id, {
    structureId: structure.id, action: "md", seed: 1, inputs: [],
    parameters: { ...mdParameters(2000), model: { kind: "lj_12_6", sigma: 1.01, epsilon: 1, cutoff: 2.5, cutoff_mode: "force_shift" } },
  });
  expect((await settle(other.attempt.id, 300_000)).state).toBe("succeeded");

  const watch = watchPage(page);
  await openRun(page, "materials", materials.md);
  await page.getByRole("button", { name: "Export" }).click();
  const dialog = page.getByRole("dialog");
  await dialog.getByRole("button", { name: "Start export" }).click();
  const link = dialog.getByRole("link", { name: "Download ZIP" });
  await expect(link).toBeVisible({ timeout: 120_000 });
  const sha = await dialog.locator("code").textContent();
  const [download] = await Promise.all([page.waitForEvent("download"), link.click()]);
  expect(createHash("sha256").update(readFileSync(await download.path())).digest("hex")).toBe(sha);
  watch.assertClean();

  await page.goto(`/materials/compare?runs=${encodeURIComponent(JSON.stringify([materials.md, other.attempt.id]))}`);
  // Two chosen runs are compared at once; runs of another model are refused until that is allowed.
  await expect(page.getByRole("list", { name: "Runs" }).getByRole("listitem")).toHaveCount(3); // two runs and "+ Add run"
  await expect(page.getByRole("alert")).toContainText("use different models");
  await expect(page.getByRole("table", { name: "Results" })).toHaveCount(0);
  await page.getByRole("button", { name: "Compare anyway" }).click();
  const results = page.getByRole("table", { name: "Results" });
  await expect(results.getByRole("columnheader", { name: /^A/ })).toBeVisible();
  await expect(results.getByRole("columnheader", { name: /^B/ })).toBeVisible();
  await expect(page.getByRole("table", { name: "What differs" }).getByRole("rowheader", { name: "Sigma" })).toBeVisible();
});
