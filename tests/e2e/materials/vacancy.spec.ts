import { expect, test, type Page } from "@playwright/test";
import { api, newProject, settle, unwrap } from "../../integration/helpers/api.ts";
import { openRun } from "../../integration/helpers/page.ts";
import { baseUrl } from "../../integration/helpers/stack.ts";
import { oracle, raw, seedStructure, shown } from "./world.ts";

type Started = { pid: string; studyId: string; pristine: string; vacancy: string };

/** Starts a vacancy study of atom 1 from the designer and waits for both relaxations. */
async function start(page: Page, change: (page: Page) => Promise<void> = async () => {}, pid?: string): Promise<Started> {
  pid ??= (await newProject("materials")).id;
  // The designer starts from the newest structure, and an earlier study left one with an atom removed.
  await seedStructure(pid);
  await page.goto(`${baseUrl}/materials/projects/${pid}/experiments/new`);
  await page.getByLabel("Template").selectOption("relax");
  await page.getByText("Studies: run many at once, or remove an atom").click();
  await change(page);
  await page.getByLabel("Removed atom id").fill("1");
  await page.getByRole("button", { name: "Start vacancy study" }).click();
  await page.waitForURL(/\/materials\/studies\//);
  const studyId = new URL(page.url()).pathname.split("/").at(-1)!;
  const study = await unwrap(api().getStudy(studyId));
  const attempt = (flag: number) => study.points.find((p) => p.label.vacancy === flag)!.attempt.id;
  for (const flag of [0, 1]) await settle(attempt(flag), 300_000);
  await page.reload();
  return { pid, studyId, pristine: attempt(0), vacancy: attempt(1) };
}

const triples = (values: number[]) => Array.from({ length: values.length / 3 }, (_, i) => values.slice(3 * i, 3 * i + 3));
const compute = (page: Page) => page.getByRole("button", { name: "Compute formation energy" });

/** The request the page makes, sent directly. */
async function analyze(pid: string, pristine: string, vacancy: string) {
  const config = await raw.config(pristine) as unknown as Record<string, unknown>;
  const dropped = ["schema_version", "edition", "action", "units", "seed", "structure", "sampler"];
  const parameters = Object.fromEntries(Object.entries(config).filter(([key]) => !dropped.includes(key)));
  const recipeId = (await unwrap(api().getAttempt(pristine))).recipeId;
  const structureId = (await unwrap(api().getProject(pid))).recipes.find((r) => r.id === recipeId)!.structureId;
  return api().createRecipe(pid, {
    structureId, action: "analyze", seed: config.seed as number,
    parameters: { ...parameters, definition: { kind: "vacancy_formation" } },
    inputs: [{ name: "pristine", attemptId: pristine }, { name: "vacancy", attemptId: vacancy }],
  });
}

test("T-M-D06 T-M-A19 the formation energy is the engine's and matches the formula", async ({ page }) => {
  const s = await start(page);
  await page.getByText("Runs of this study", { exact: true }).click();
  await expect(page.getByRole("list", { name: "Points" }).getByText("Accepted")).toHaveCount(2);
  const ids = await raw.rows(s.vacancy, "ids.bsar");
  expect(ids.values).toEqual(Array.from({ length: 255 }, (_, i) => i + 2));

  await compute(page).click();
  const energy = page.getByTestId("vacancy_formation_energy");
  await expect(energy).toBeVisible({ timeout: 300_000 });
  await expect(energy).toContainText("ε");
  const jobs = await unwrap(api().listJobs({ projectId: s.pid }));
  const analysis = jobs.items.find((j) => j.attempt.action === "analyze")!.attempt.id;
  expect((await raw.config(analysis) as unknown as { structure: { atoms: { ids: number[] } } }).structure.atoms.ids).toHaveLength(256);

  const value = async (aid: string) =>
    ((await raw.summary(aid)) as Record<string, { value: number }>).energy_potential_final!.value;
  const expected = (await value(s.vacancy)) - (255 / 256) * (await value(s.pristine));
  const got = await shown(energy);
  expect(Math.abs(got - expected)).toBeLessThanOrEqual(1e-12);

  const cell = (await raw.config(s.pristine) as unknown as { structure: { cell: number[] } }).structure.cell;
  const frame = async (aid: string) => ({
    ids: (await raw.rows(aid, "ids.bsar")).values,
    positions: triples((await raw.rows(aid, "positions.bsar")).values),
  });
  const bulk = await frame(s.pristine);
  const hole = await frame(s.vacancy);
  const total = (positions: number[][]) =>
    oracle<number>("lj_total", JSON.stringify(positions), JSON.stringify(cell), "2.5", '"force_shift"');
  expect(Math.abs(got - ((await total(hole.positions)) - (255 / 256) * (await total(bulk.positions))))).toBeLessThanOrEqual(1e-9);

  let farthest = 0;
  for (const [row, id] of hole.ids.entries()) {
    const before = bulk.positions[bulk.ids.indexOf(id)]!;
    const moved = await oracle<number>("periodic_distance", JSON.stringify(before), JSON.stringify(hole.positions[row]), JSON.stringify(cell));
    farthest = Math.max(farthest, moved);
  }
  expect(Math.abs((await shown(page.getByTestId("max_displacement"))) - farthest)).toBeLessThanOrEqual(1e-10);

  await test.step("the relaxation view shows the stored trace and geometry", async () => {
    await openRun(page, "materials", s.vacancy);
    await page.getByRole("tab", { name: "Relaxation" }).click();
    const trace = await raw.rows(s.vacancy, "relax_trace.bsar");
    const rows = page.getByRole("group", { name: "Relaxation trace" }).locator("tbody tr:not([aria-hidden])");
    const cells = await rows.first().locator("td").evaluateAll((tds) => tds.map((c) => Number(c.getAttribute("title"))));
    expect(cells).toEqual(trace.values.slice(0, 3));
    const geometry = page.getByRole("group", { name: "Relaxation final positions" }).locator("tbody tr:not([aria-hidden])");
    const first = await geometry.first().locator("td").evaluateAll((tds) => tds.map((c) => Number(c.getAttribute("title"))));
    expect(first).toEqual([hole.ids[0], ...hole.positions[0]!]);
  });

  await test.step("a vacancy relaxed with another cutoff cannot be paired", async () => {
    const other = await start(page, async (p) => {
      await p.getByText("Advanced", { exact: true }).click();
      await p.getByLabel("Cutoff (σ)").fill("3.0");
    }, s.pid);
    const refused = await analyze(s.pid, s.pristine, other.vacancy);
    expect(refused.ok ? "ok" : refused.error.status).toBe(422);
  });
});

test("T-M-D06 a nonconverged pair gives no number", async ({ page }) => {
  const s = await start(page, async (p) => { await p.getByLabel("Maximum steps").fill("1"); });
  await expect(compute(page)).toHaveAttribute("aria-disabled", "true");
  await expect(page.getByText(/Relaxation did not converge/)).toBeVisible();
  await expect(page.getByTestId("vacancy_formation_energy")).toHaveCount(0);
  const refused = await analyze(s.pid, s.pristine, s.vacancy);
  expect(refused.ok).toBe(false);

  await openRun(page, "materials", s.vacancy);
  await page.getByRole("tab", { name: "Relaxation" }).click();
  await expect(page.getByRole("group", { name: /Relaxation trace/ })).toBeVisible();
  await expect(page.getByRole("group", { name: /Relaxation final positions/ })).toBeVisible();
});
