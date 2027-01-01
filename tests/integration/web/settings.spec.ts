// W06-09: preferences, storage and diagnostics.
import { readFileSync } from "node:fs";
import { expect, test } from "@playwright/test";
import { api, unwrap } from "../helpers/api.ts";
import { seedExamples } from "../helpers/examples.ts";
import { watchPage } from "../helpers/page.ts";

test("W06-09 T-M-S18 T-Q-S18 preferences, storage and diagnostics", async ({ page }) => {
  const { materials } = await seedExamples();
  const watch = watchPage(page);
  await page.goto("/settings");
  await page.getByLabel("Theme").selectOption("dark");
  await expect.poll(async () => (await unwrap(api().getPreferences())).theme).toBe("dark");
  await page.reload();
  await expect(page.getByLabel("Theme")).toHaveValue("dark");

  const { storage } = await unwrap(api().capabilities());
  await expect(page.getByText(/used, .* free/)).toBeVisible();
  const [used, free] = (await page.getByText(/used, .* free/).textContent())!.split(",");
  const bytes = (text: string) => {
    const [value, unit] = text.trim().split(" ");
    return Number(value) * 1024 ** ["B", "KiB", "MiB", "GiB", "TiB"].indexOf(unit);
  };
  // Shown rounded; the reply moves a little between the two reads.
  expect(Math.abs(bytes(used) / storage.usedBytes - 1)).toBeLessThan(0.1);
  expect(Math.abs(bytes(free) / storage.freeBytes - 1)).toBeLessThan(0.1);

  await page.getByText("Choose runs to include…").click();
  await page.getByRole("checkbox", { name: /: / }).first().check();
  const [download] = await Promise.all([page.waitForEvent("download"), page.getByRole("button", { name: "Download diagnostics" }).click()]);
  const text = readFileSync(await download.path(), "utf-8");
  const bundle = JSON.parse(text) as { attempts: object[] };
  expect(Object.keys(bundle).sort()).toEqual(["attempts", "generatedAt", "version"]);
  expect(bundle.attempts).toHaveLength(1);
  expect(Object.keys(bundle.attempts[0]).sort()).toEqual(["engineVersion", "errorCode", "id", "state", "wallMs", "workerDigest"]);
  expect(text).not.toContain((await unwrap(api().getProject(materials.projectId))).name);
  watch.assertClean();

  // Somebody else saves first: this page's version is stale.
  const current = await unwrap(api().getPreferences());
  await unwrap(api().updatePreferences({ theme: "light" }, { ifMatch: current.rowVersion }));
  await page.getByLabel("Number format").selectOption("scientific");
  await expect(page.getByRole("alert")).toContainText("Changed elsewhere");
});
