import { expect, test, type Page } from "@playwright/test";
import { api, unwrap } from "../../integration/helpers/api.ts";
import { openRun } from "../../integration/helpers/page.ts";
import { limits } from "../../../apps/web/src/editions/materials/content.ts";
import { apiRun, chunks, csvRows, downloaded, MC, NVE, openView, RUN_MS, seed, summaryOf } from "./runs.ts";
import { noText, oracle, raw, shown } from "./world.ts";

const panel = (page: Page, name: "Radial distribution function" | "Mean squared displacement") => page.getByRole("region", { name });
const rowsTable = (page: Page, name: "Radial distribution function" | "Mean squared displacement") =>
  panel(page, name).getByRole("group", { name }).locator("table");
/** The last CSV button of a panel is the one of its table. */
const tableCsv = async (page: Page, name: "Radial distribution function" | "Mean squared displacement") =>
  csvRows((await downloaded(page, panel(page, name).getByRole("button", { name: "Download CSV" }).last())).bytes.toString());

/** Presses "Compute" and returns the id of the analysis it started, read from the URL. */
async function compute(page: Page, kind: "rdf" | "msd"): Promise<string> {
  await page.getByRole("button", { name: `Compute ${kind.toUpperCase()}` }).click();
  await page.waitForURL(new RegExp(`${kind}=`));
  const name = kind === "rdf" ? "Radial distribution function" : "Mean squared displacement";
  await expect(rowsTable(page, name)).toBeVisible({ timeout: RUN_MS });
  return new URL(page.url()).searchParams.get(kind)!;
}

test("T-M-D05 T-M-A18 RDF and MSD equal the stored rows and the Python oracle", async ({ page }) => {
  const s = await seed();
  const aid = await apiRun(s, "md", NVE);
  await openView(page, aid, "Results");

  const rdf = await compute(page, "rdf");
  const cell = ((await raw.config(aid)) as unknown as { structure: { cell: number[] } }).structure.cell;
  const rMax = Math.min(...cell) / 2;
  expect(((await raw.config(rdf)) as unknown as { definition: unknown }).definition).toEqual({ kind: "rdf", bins: 200, r_max: rMax });
  const stored = await raw.rows(rdf, "rdf.bsar");
  const want = chunks(stored.values, stored.shape[1]!);
  expect(want).toHaveLength(200);
  await expect(rowsTable(page, "Radial distribution function")).toHaveAttribute("aria-rowcount", "201");
  expect(await tableCsv(page, "Radial distribution function")).toEqual(want);
  const all = await raw.rows(aid, "positions.bsar");
  const frames = chunks(all.values, all.shape[1]! * 3);
  const g = await oracle<number[]>("rdf", JSON.stringify(frames), JSON.stringify(cell), "200", JSON.stringify(rMax));
  g.forEach((value, k) => expect(Math.abs(value - want[k]![1]!), `bin ${k}`).toBeLessThanOrEqual(1e-10));

  const msd = await compute(page, "msd");
  expect(((await raw.config(msd)) as unknown as { definition: unknown }).definition).toEqual({ kind: "msd", max_lag_frames: 80 });
  const curve = chunks((await raw.rows(msd, "msd.bsar")).values, 2);
  expect(curve).toHaveLength(81);
  expect(curve[0]![1]).toBe(0);
  expect(await tableCsv(page, "Mean squared displacement")).toEqual(curve);
  for (const header of ["r (sigma)", "msd (sigma^2)", "lag_time (tau)"]) {
    await expect(page.getByRole("columnheader", { name: header })).toBeVisible();
  }
  const summary = await summaryOf(msd);
  if (summary.diffusion) {
    expect(await shown(page.getByTestId("diffusion"))).toBe(summary.diffusion.value);
    await expect(page.getByTestId("diffusion")).toContainText("sigma^2/tau");
  } else {
    await expect(panel(page, "Mean squared displacement").getByText(/Diffusion coefficient: Not available/)).toBeVisible();
  }

  const manifest = await raw.manifest(aid);
  for (const sentence of [...limits, ...manifest.limitations]) await expect(page.getByRole("main")).toContainText(sentence);
  expect(await shown(page.getByTestId("pressure_mean"))).toBe((await summaryOf(aid)).pressure_mean!.value);

  const png = await downloaded(page, panel(page, "Radial distribution function").getByRole("button", { name: "Download PNG" }));
  expect(png.name).toBe(`${rdf}-rdf.png`);
  expect([...png.bytes.subarray(0, 8)]).toEqual([137, 80, 78, 71, 13, 10, 26, 10]);
});

test("T-M-D05 80 frames are too few for a diffusion value", async ({ page }) => {
  const s = await seed();
  const aid = await apiRun(s, "md", { ...NVE, sampling: { ...NVE.sampling, trajectory_stride: 100 } });
  await openView(page, aid, "Results");
  await compute(page, "msd");
  await expect(panel(page, "Mean squared displacement").getByText(/Not available: fewer than 100 frames/)).toBeVisible();
  await expect(page.getByTestId("diffusion")).toHaveCount(0);
});

test("T-M-A18 an MC run has no MSD, diffusion or time", async ({ page }) => {
  const s = await seed();
  const aid = await apiRun(s, "mc", MC);
  await openView(page, aid, "Results");
  await expect(panel(page, "Radial distribution function")).toBeVisible();
  await expect(page.getByRole("button", { name: "Compute MSD" })).toHaveCount(0);
  await noText(page, /diffusion|\btime\b/i);
  const { sampler: _, ...parameters } = MC;
  const refused = await api().createRecipe(s.pid, {
    structureId: s.structureId, action: "analyze", seed: 1,
    parameters: { ...parameters, definition: { kind: "msd", max_lag_frames: 10 } },
    inputs: [{ name: "run", attemptId: aid }],
  });
  expect(refused.ok).toBe(false);
  if (!refused.ok) {
    expect(refused.error.status).toBe(422);
    expect(refused.error.issues.map((i) => i.path)).toContain("/definition/kind");
  }
});

test("T-M-D05 a corrupted thermo file shows the integrity error and no chart", async ({ page }) => {
  const s = await seed();
  const aid = await apiRun(s, "md", { ...NVE, sampler: { kind: "nve", dt: 0.002, steps: 3000 } });
  await raw.corrupt(aid, "thermo.bsar");
  await openView(page, aid, "Results");
  await expect(page.getByRole("alert")).toContainText("integrity");
  await expect(page.getByRole("figure")).toHaveCount(0);
  await expect(page.getByTestId("total_last")).toHaveCount(0);
});

test("T-M-D03 a drifting run warns and is Partial", async ({ page }) => {
  const s = await seed();
  const aid = await apiRun(s, "md", {
    ...NVE, sampler: { kind: "nve", dt: 0.02, steps: 300 }, sampling: { warmup_steps: 0, thermo_stride: 10, trajectory_stride: 50 },
  });
  expect((await unwrap(api().getAttempt(aid))).validity).toBe("partial");
  await openRun(page, "materials", aid);
  await page.getByRole("tab", { name: "Diagnostics" }).click();
  await expect(page.getByRole("main")).toContainText("nve_drift");
  await page.getByRole("tab", { name: "Results" }).click();
  await expect(page.getByRole("region", { name: "Thermodynamics" }).getByText("Partial", { exact: true }).first()).toBeVisible();
});
