// W06-06: the life of a project, in the browser.
import { expect, test } from "@playwright/test";
import { api, unwrap } from "../helpers/api.ts";
import { seedExamples } from "../helpers/examples.ts";
import { watchPage } from "../helpers/page.ts";

test("W06-06 project lifecycle, delete and restore", async ({ page, context }) => {
  const { materials } = await seedExamples();
  const before = await unwrap(api().getProject(materials.projectId));
  const watch = watchPage(page);
  await page.goto("/");
  await page.getByLabel("Name", { exact: true }).fill("Lifecycle");
  await page.getByRole("button", { name: "Create project" }).click();
  await expect(page.getByRole("heading", { level: 1, name: "Lifecycle" })).toBeVisible();
  const url = page.url();

  const rename = async (on: typeof page, name: string) => {
    await on.getByRole("button", { name: "Rename" }).click();
    await on.getByLabel("Project name").fill(name);
    await on.getByRole("button", { name: "Save" }).click();
  };
  const other = await context.newPage();
  await other.goto(url);
  await expect(other.getByRole("heading", { level: 1, name: "Lifecycle" })).toBeVisible();
  await rename(page, "First name");
  await expect(page.getByRole("heading", { level: 1, name: "First name" })).toBeVisible();
  watch.assertClean();
  await rename(other, "Second name");
  await expect(other.getByRole("alert")).toContainText("Changed elsewhere");
  await page.reload();
  await expect(page.getByRole("heading", { level: 1, name: "First name" })).toBeVisible();
  await other.close();

  await page.getByRole("button", { name: "Duplicate" }).click();
  await page.getByRole("button", { name: "Archive", exact: true }).click();
  await expect(page.getByRole("button", { name: "Unarchive" })).toBeVisible();
  await page.getByRole("button", { name: "Unarchive" }).click();

  await page.goto(`/materials/projects/${materials.projectId}`);
  const listed = async () => [
    await page.getByRole("region", { name: "Structures" }).getByRole("listitem").allTextContents(),
    await page.getByRole("region", { name: "Recipes" }).getByRole("listitem").allTextContents(),
  ];
  await expect(page.getByRole("region", { name: "Recipes" }).getByRole("listitem")).toHaveCount(before.recipes.length);
  const contents = await listed();
  expect(contents[0]).toHaveLength(before.structures.length);
  await page.getByRole("button", { name: "Delete" }).first().click();
  const dialog = page.getByRole("dialog");
  await expect(dialog).toContainText("can be restored for 30 days");
  await dialog.getByRole("button", { name: "Delete" }).click();
  await expect(page.getByRole("heading", { level: 1, name: "Watch atoms and electrons being calculated" })).toBeVisible();
  await page.goto(`/materials/projects/${materials.projectId}`);
  await expect(page.getByRole("heading", { level: 1, name: "Page not found" })).toBeVisible();

  await page.goto("/");
  await page.getByLabel("Deleted").check();
  await page.getByRole("listitem").filter({ hasText: before.name }).getByRole("button", { name: "Restore" }).click();
  await page.goto(`/materials/projects/${materials.projectId}`);
  await expect(page.getByRole("region", { name: "Recipes" }).getByRole("listitem")).toHaveCount(before.recipes.length);
  expect(await listed()).toEqual(contents);
});
