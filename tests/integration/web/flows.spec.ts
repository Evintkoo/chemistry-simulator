// The main journeys through the pages, on the real app: a question answered, a value changed and run again, another
// molecule, a comparison from a result, the run page's menu and the list of simulations.
import { expect, test, type Page } from "@playwright/test";
import { api, unwrap } from "../helpers/api.ts";
import { waitForState, watchPage } from "../helpers/page.ts";
import { baseUrl } from "../helpers/stack.ts";

const RUN_MS = 600_000;
// A control that is not there fails at once, not when the test runs out of time.
test.use({ actionTimeout: 180_000 });
const runId = (page: Page): string => new URL(page.url()).pathname.split("/").at(-1)!;
const title = (page: Page) => page.getByRole("heading", { level: 1 });

/** Picks an entry of an open menu, whichever way the menu names its entries. */
const entry = (page: Page, name: string | RegExp) =>
  page.getByRole("button", { name, exact: true }).or(page.getByRole("menuitem", { name, exact: true }))
    .or(page.getByRole("link", { name, exact: true })).first();

/** Starts an example from Home and waits for its stored, accepted result. */
async function runExample(page: Page, edition: "materials" | "quantum", example: string): Promise<string> {
  await page.goto(`${baseUrl}/`);
  await page.getByRole("button", { name: new RegExp(`^Run live ?: ${example}$`) }).click();
  await page.waitForURL(new RegExp(`/${edition}/runs/`));
  await waitForState(page, "succeeded", RUN_MS);
  return runId(page);
}

test("a question on Home leads to a finished study", async ({ page }) => {
  test.setTimeout(900_000);
  const watch = watchPage(page);
  await page.goto(`${baseUrl}/`);
  await page.getByRole("button", { name: "How does energy change with bond length?" }).click();
  await page.waitForURL(/\/quantum\/runs\//);
  const sheet = page.getByRole("dialog", { name: "Study" });
  const start = sheet.getByRole("button", { name: /^Start \d+ runs$/ });
  await expect(start).toBeEnabled({ timeout: RUN_MS });
  const runs = Number(/\d+/.exec(await start.innerText())![0]);
  await start.click();
  await page.waitForURL(/\/quantum\/studies\//);
  await expect(title(page)).toContainText("How does energy change with bond length?");
  await expect(page.getByText(`${runs} of ${runs} runs done`)).toBeVisible({ timeout: RUN_MS });
  await expect(page.getByRole("img", { name: /bond scan/ })).toBeVisible();
  watch.assertClean();
});

test("a changed value runs again, and the result is compared with the one before", async ({ page }) => {
  test.setTimeout(900_000);
  const watch = watchPage(page);
  const first = await runExample(page, "materials", "Crystal melting into a liquid");
  await page.getByRole("radio", { name: "Hot", exact: true }).click();
  await page.getByRole("button", { name: "Run with changes" }).click();
  await expect.poll(() => runId(page)).not.toBe(first);
  await waitForState(page, "succeeded", RUN_MS);
  const second = runId(page);
  // Both runs are in the menu, and the one on screen says so.
  await page.getByRole("button", { name: /^Actions for / }).click();
  await expect(entry(page, /^Run 2 · .*\(shown\)$/)).toBeVisible();
  await expect(entry(page, /^Run 1 · /)).toBeVisible();
  await page.keyboard.press("Escape");

  await page.getByRole("button", { name: "Compare", exact: true }).click();
  await page.waitForURL(/\/materials\/compare/);
  const add = page.getByRole("dialog", { name: "Add runs" });
  const name = (await unwrap(api().getAttempt(second))).projectName;
  await add.getByRole("group", { name, exact: true }).getByRole("checkbox").and(add.locator("input:not(:checked)")).first().check();
  await add.getByRole("button", { name: "Done" }).click();
  await expect(page.getByRole("list", { name: "Runs" })).toContainText(name);
  await expect(page.getByRole("table", { name: "What differs" }).getByRole("rowheader", { name: "Starting temperature" })).toBeVisible();
  await expect(page.getByRole("table", { name: "Results" }).locator("tbody tr").first()).toBeVisible();
  watch.assertClean();
});

test("another molecule is picked beside the stage and run", async ({ page }) => {
  test.setTimeout(900_000);
  const watch = watchPage(page);
  const first = await runExample(page, "quantum", "The hydrogen molecule");
  await page.getByRole("radio", { name: "Water", exact: true }).click();
  await page.getByRole("button", { name: "Run with changes" }).click();
  await expect.poll(() => runId(page)).not.toBe(first);
  await waitForState(page, "succeeded", RUN_MS);
  await expect(page.getByRole("radio", { name: "Water", exact: true })).toBeChecked();
  await page.getByRole("button", { name: /^(Build or import|Edit molecule)…$/ }).click();
  const sheet = page.getByRole("dialog", { name: "Edit molecule" });
  await expect(sheet.getByRole("button", { name: "Add atom" })).toBeVisible();
  await expect(sheet.getByRole("button", { name: "Use this molecule" })).toBeVisible();
  watch.assertClean();
});

test("the run page's menu and the list of simulations reach every action and restore", async ({ page }) => {
  test.setTimeout(900_000);
  const watch = watchPage(page);
  await runExample(page, "quantum", "The hydrogen molecule");
  const unique = `Flow ${Date.now()}`;
  const menu = async (name: string, item: string) => {
    await page.getByRole("button", { name: `Actions for ${name}`, exact: true }).click();
    await entry(page, item).click();
  };

  await menu(await title(page).innerText(), "Rename");
  await page.getByRole("dialog").getByLabel("Name", { exact: true }).fill(unique);
  await page.getByRole("button", { name: "Save name" }).click();
  await expect(title(page)).toHaveText(unique);
  await menu(unique, "History");
  await expect(page.getByRole("group", { name: "History" })).toBeVisible();
  await page.goBack();
  await menu(unique, "Delete");
  await page.getByRole("dialog").getByRole("button", { name: "Delete", exact: true }).click();
  await expect(title(page)).toHaveText("My simulations");

  // The filters: by name, by kind and by what was deleted.
  const row = page.getByRole("button", { name: `Actions for ${unique}`, exact: true });
  await page.getByLabel("Search").fill(unique);
  await expect(page.getByText(`Nothing matches “${unique}”.`)).toBeVisible();
  await page.goto(`${baseUrl}/simulations?show=deleted&kind=materials&q=${encodeURIComponent(unique)}`);
  await expect(page.getByText(`Nothing matches “${unique}”.`)).toBeVisible();
  await page.goto(`${baseUrl}/simulations?show=deleted&kind=quantum&q=${encodeURIComponent(unique)}`);
  await menu(unique, "Restore");
  await expect(row).toHaveCount(0);
  await page.goto(`${baseUrl}/simulations?q=${encodeURIComponent(unique)}`);
  await expect(row).toBeVisible();
  await page.goto(`${baseUrl}/simulations?only=problems&q=${encodeURIComponent(unique)}`);
  await expect(page.getByText(`Nothing matches “${unique}”.`)).toBeVisible();
  watch.assertClean();
});

test("the pictures of a field run lead to the run it came from", async ({ page }) => {
  test.setTimeout(900_000);
  const watch = watchPage(page);
  // A simulation of its own, so that the field's source is the only run it could come from.
  const source = await runExample(page, "quantum", "The hydrogen molecule");
  const picture = (name: string) => page.getByRole("radio", { name, exact: true });
  // A watched run ends on its last live density, already chosen: leaving it asks for the computed one.
  await picture("Molecule").click();
  await picture("Electron density").click();
  await expect(page).toHaveURL(new RegExp(`/quantum/runs/${source}\\?.*field=`), { timeout: RUN_MS });
  await expect(picture("Electron density")).toBeChecked({ timeout: RUN_MS });
  const field = new URL(page.url()).searchParams.get("field")!;

  await page.goto(`${baseUrl}/quantum/runs/${field}`);
  await expect(picture("Electron density")).toBeChecked({ timeout: RUN_MS });
  await picture("Highest filled orbital").click();
  await expect(page).toHaveURL(new RegExp(`/quantum/runs/${source}\\?.*field=`), { timeout: RUN_MS });
  await expect(picture("Highest filled orbital")).toBeChecked({ timeout: RUN_MS });

  await page.goto(`${baseUrl}/quantum/runs/${field}`);
  await picture("Molecule").click();
  await expect(page).toHaveURL(new RegExp(`/quantum/runs/${source}(\\?(?!.*field=).*)?$`));
  await expect(picture("Molecule")).toBeChecked();
  watch.assertClean();
});
