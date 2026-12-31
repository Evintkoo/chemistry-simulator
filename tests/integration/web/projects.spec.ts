// W06-06: the life of a project, in the browser.
import { expect, test } from "@playwright/test";
import { api, unwrap } from "../helpers/api.ts";
import { seedExamples } from "../helpers/examples.ts";
import { watchPage } from "../helpers/page.ts";

test("W06-06 project lifecycle, delete and restore", async ({ page, context }) => {
  const { materials } = await seedExamples();
  const before = await unwrap(api().getProject(materials.projectId));
  const watch = watchPage(page);
  await page.goto("/simulations");
  await page.getByRole("button", { name: "New simulation" }).click();
  await page.getByRole("button", { name: "Atoms in a box" }).or(page.getByRole("menuitem", { name: "Atoms in a box" })).click();
  await expect(page).toHaveURL(/\/experiments\/new/);
  const made = /projects\/([0-9a-f-]{36})/.exec(page.url())![1]!;
  const url = `/materials/projects/${made}?view=history`;
  await page.goto(url);
  const heading = (on: typeof page, name: string) => on.getByRole("heading", { level: 1, name, exact: true });
  const first = (await unwrap(api().getProject(made))).name;
  await expect(heading(page, first)).toBeVisible();

  const choose = async (on: typeof page, item: string) => {
    const title = await on.getByRole("heading", { level: 1 }).innerText();
    await on.getByRole("button", { name: `Actions for ${title}` }).click();
    await on.getByRole("button", { name: item, exact: true }).or(on.getByRole("menuitem", { name: item, exact: true })).click();
  };
  const rename = async (on: typeof page, name: string) => {
    await choose(on, "Rename");
    await on.getByLabel("Simulation name").fill(name);
    await on.getByRole("button", { name: "Save" }).click();
  };
  const other = await context.newPage();
  await other.goto(url);
  await expect(heading(other, first)).toBeVisible();
  await rename(page, "First name");
  await expect(heading(page, "First name")).toBeVisible();
  watch.assertClean();
  await rename(other, "Second name");
  await expect(other.getByRole("alert")).toContainText("Changed elsewhere");
  await page.reload();
  await expect(heading(page, "First name")).toBeVisible();
  await other.close();

  const copies = async () => (await unwrap(api().listProjects({ q: "First name", limit: 100 }))).items.length;
  const had = await copies();
  await choose(page, "Duplicate");
  await expect.poll(copies).toBe(had + 1);
  await choose(page, "Archive");
  await expect.poll(async () => (await unwrap(api().getProject(made))).archivedAt).not.toBeNull();
  await choose(page, "Unarchive");
  await expect.poll(async () => (await unwrap(api().getProject(made))).archivedAt).toBeNull();

  await page.goto(`/materials/projects/${materials.projectId}?view=history`);
  const rows = (name: string) => page.getByRole("region", { name, exact: true }).getByRole("listitem");
  const listed = async () => [await rows("Atoms").allTextContents(), await rows("Setups").allTextContents()];
  await expect(rows("Setups")).toHaveCount(before.recipes.length);
  const contents = await listed();
  expect(contents[0]).toHaveLength(before.structures.length);
  await choose(page, "Delete");
  const dialog = page.getByRole("dialog");
  await expect(dialog).toContainText("can be restored for 30 days");
  await dialog.getByRole("button", { name: "Delete", exact: true }).click();
  await expect(page.getByRole("heading", { level: 1, name: "My simulations" })).toBeVisible();
  await page.goto(`/materials/projects/${materials.projectId}`);
  await expect(page.getByRole("heading", { level: 1, name: "Page not found" })).toBeVisible();

  await page.goto("/simulations?show=deleted");
  await page.getByRole("button", { name: `Actions for ${before.name}` }).first().click();
  await page.getByRole("button", { name: "Restore" }).or(page.getByRole("menuitem", { name: "Restore" })).click();
  await expect(page.getByRole("button", { name: `Actions for ${before.name}` })).toHaveCount(0);
  await page.goto(`/materials/projects/${materials.projectId}?view=history`);
  await expect(rows("Setups")).toHaveCount(before.recipes.length);
  expect(await listed()).toEqual(contents);
});
