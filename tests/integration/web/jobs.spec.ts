// W06-05: resume from the run page.
import { expect, test } from "@playwright/test";
import { api, newProject, submit, unwrap } from "../helpers/api.ts";
import { fcc, h2, mdParameters, scfParameters } from "../helpers/examples.ts";
import { openDetails, openRun, waitForState, watchPage } from "../helpers/page.ts";
import { seedExamples } from "../helpers/examples.ts";

test("W06-05 resume a cancelled md run", async ({ page }) => {
  await seedExamples();
  const watch = watchPage(page);
  const materials = await newProject("materials", "W06-05");
  const structure = await unwrap(api().createStructure(materials.id, { source: "inline", structure: fcc(4), parentId: null }));
  const long = (seed: number) =>
    submit(materials.id, { structureId: structure.id, action: "md", seed, parameters: mdParameters(200_000), inputs: [] });
  const jobs = async (projectId: string) => (await unwrap(api().listJobs({ projectId }))).items.length;

  const running = (await long(1)).attempt.id;
  await openRun(page, "materials", running);
  await waitForState(page, "running", 60_000);
  await openDetails(page);
  await page.getByText("Events", { exact: true }).click();
  await expect(page.getByRole("list", { name: "Events" }).getByRole("listitem").first()).toBeVisible();

  // The single slot is taken, so these two stay queued.
  const queued = (await long(2)).attempt.id;
  const quantum = await newProject("quantum", "W06-05");
  const molecule = await unwrap(api().createStructure(quantum.id, { source: "inline", structure: h2(), parentId: null }));
  const scf = (await submit(quantum.id, { structureId: molecule.id, action: "scf", seed: 1, parameters: scfParameters(), inputs: [] })).attempt.id;

  // Cancelled while still queued: once the slot is free it would run, and then it could be resumed.
  await unwrap(api().cancelAttempt(queued));
  await page.getByRole("button", { name: "Cancel", exact: true }).click();
  await waitForState(page, "cancelled", 30_000);
  await page.getByRole("button", { name: "Resume" }).click();
  await expect(page).not.toHaveURL(new RegExp(running));
  await expect(page).toHaveURL(/\/materials\/runs\/[0-9a-f-]{36}/);
  watch.assertClean();
  const resumed = page.url().split("/").at(-1)!.split("?")[0];
  await unwrap(api().cancelAttempt(resumed));

  await openRun(page, "materials", queued);
  await waitForState(page, "cancelled", 30_000);
  const before = await jobs(materials.id);
  await page.getByRole("button", { name: "Resume" }).click();
  await expect(page.getByRole("alert")).toContainText("unsupported");
  expect(await jobs(materials.id)).toBe(before);

  await unwrap(api().cancelAttempt(scf)).catch(() => {}); // it may have finished already
  await openRun(page, "quantum", scf);
  // The run may have beaten the cancel: a succeeded one is run again, any other ended one retried.
  await expect(page.getByRole("button", { name: /^(Retry|Run again)$/ })).toBeVisible();
  await expect(page.getByRole("button", { name: "Resume" })).toHaveCount(0);
});
