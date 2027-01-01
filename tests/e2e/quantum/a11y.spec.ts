// Every quantum page and run view, in both themes, at four widths and at 200% zoom.
import { expect, test, type Page } from "@playwright/test";
import { api } from "../../integration/helpers/api.ts";
import { expectAccessible, watchPage } from "../../integration/helpers/page.ts";
import { H2, fieldRun, scfRun } from "./support/runs.ts";

const WIDTHS = [360, 768, 1024, 1440];
let pages: { name: string; path: string; ready(page: Page): Promise<void> }[];
/** A comparison of two models, which the server refuses until asked again. */
let mixed = "";

test.beforeAll(async () => {
  const run = await scfRun(H2);
  const field = await fieldRun(run, {
    quantity: "density", orbital: 1,
    grid: { origin: [-4, -4, -3], axes: [[0.5, 0, 0], [0, 0.5, 0], [0, 0, 0.5]], shape: [17, 17, 16] },
  });
  const attempt = await api().getAttempt(run.attemptId);
  if (!attempt.ok) throw new Error(attempt.error.message);
  const study = await api().createStudy(
    { projectId: run.projectId, recipeId: attempt.value.recipeId, kind: "bond_scan", distancesBohr: [1.2, 1.4] },
    { idempotencyKey: crypto.randomUUID() },
  );
  if (!study.ok) throw new Error(study.error.message);
  const second = await scfRun(H2, { maxIterations: "99" });
  const other = await scfRun(H2, { basis: "6-31g" });
  mixed = `/quantum/compare?runs=${encodeURIComponent(JSON.stringify([run.attemptId, other.attemptId]))}`;
  // A routed page owns the h1; a run view or the compare content starts at h2 under the template's heading.
  const heading = (name: string, level: 1 | 2 = 1) => async (page: Page) =>
    expect(page.getByRole("heading", { level, name, exact: true })).toBeVisible();
  const view = (id: string, name: string) => ({ name: id, path: `/quantum/runs/${run.attemptId}?view=${id}`, ready: heading(name, 2) });
  pages = [
    { name: "molecule", path: `/quantum/projects/${run.projectId}/structure`, ready: heading("Molecule") },
    { name: "designer", path: `/quantum/projects/${run.projectId}/experiments/new`,
      ready: async (page) => expect(page.getByRole("heading", { level: 1, name: /^New calculation: / })).toBeVisible() },
    view("scf", "SCF"), view("energy", "Energy"), view("scan", "Bond scan"),
    { name: "field", path: `/quantum/runs/${run.attemptId}?view=fields&field=${field}`, async ready(page) {
      await expect(page.locator("[data-mesh]")).toHaveCount(1);
    } },
    { name: "study", path: `/quantum/studies/${study.value.id}`, async ready(page) {
      await expect(page.getByRole("img", { name: /H2 bond scan/ })).toBeVisible();
    } },
    { name: "reference", path: "/quantum/reference", ready: heading("Reference results") },
    { name: "compare", path: `/quantum/compare?runs=${encodeURIComponent(JSON.stringify([run.attemptId, second.attemptId]))}`,
      ready: heading("Comparison", 2) },
  ];
});

for (const theme of ["light", "dark"] as const) {
  test(`quantum pages are accessible in the ${theme} theme`, async ({ page }) => {
    test.setTimeout(900_000);
    await page.emulateMedia({ colorScheme: theme });
    const watch = watchPage(page);
    for (const target of pages) {
      // 200% zoom of a 1440 px window is a 720 px viewport.
      for (const width of [...WIDTHS, 720]) {
        await page.setViewportSize({ width, height: 900 });
        await page.goto(target.path);
        await target.ready(page);
        await expect(page.getByRole("main").getByRole("status").filter({ hasText: "Loading" })).toHaveCount(0);
        // Every view holds more than its heading.
        expect((await page.getByRole("main").innerText()).split("\n").length, target.name).toBeGreaterThan(3);
        await test.step(`${target.name} at ${width}`, () => expectAccessible(page));
      }
    }
    watch.assertClean();
  });
}

// On its own: the browser logs the server's refusal as a console error, which the clean-page check would count.
test("the refusal of two models is accessible, and so is comparing anyway", async ({ page }) => {
  await page.goto(mixed);
  const anyway = page.getByRole("button", { name: "Compare anyway" });
  await expect(anyway).toBeVisible();
  await expectAccessible(page);
  await anyway.click();
  await expect(page.getByRole("heading", { level: 2, name: "Comparison", exact: true })).toBeVisible();
  await expectAccessible(page);
});
