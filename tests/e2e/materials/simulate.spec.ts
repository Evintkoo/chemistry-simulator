import { expect, test, type Page } from "@playwright/test";
import { settle } from "../../integration/helpers/api.ts";
import { waitForState, openView as openAnalysis } from "../../integration/helpers/page.ts";
import { baseUrl } from "../../integration/helpers/stack.ts";
import { apiRun, chunks, NVE, openView, RUN_MS, seed, summaryOf } from "./runs.ts";
import { noText, oracle, raw, shown } from "./world.ts";

/** Starts a starter run from the designer and follows it to the end on its run page. */
async function runFromTheUi(page: Page, template: "nve" | "mc") {
  const s = await seed();
  await page.goto(`${baseUrl}/materials/projects/${s.pid}/experiments/new`);
  await page.getByLabel("Template").selectOption(template);
  await page.getByRole("button", { name: "Run live", exact: true }).click();
  await page.waitForURL(/\/materials\/runs\//);
  const aid = new URL(page.url()).pathname.split("/").at(-1)!;
  await openAnalysis(page, "Data");
  await expect(page.getByRole("group", { name: "Metrics" })).toBeVisible({ timeout: RUN_MS });
  await waitForState(page, "succeeded", RUN_MS);
  await settle(aid, RUN_MS);
  await openAnalysis(page, "Results");
  await expect(page.getByRole("region", { name: "Thermodynamics" }).getByText("Accepted").first()).toBeVisible();
  return aid;
}

async function thermo(aid: string) {
  const columns = ((await raw.summary(aid)) as unknown as { thermo_columns: string[] }).thermo_columns;
  const rows = chunks((await raw.rows(aid, "thermo.bsar")).values, columns.length);
  return { columns, rows, column: (name: string) => rows.map((r) => r[columns.indexOf(name)]!) };
}

const table = (page: Page) => page.getByRole("group", { name: "Thermodynamic rows" });

async function summaryMatches(page: Page, aid: string): Promise<void> {
  const summary = await summaryOf(aid);
  for (const quantity of ["potential", "temperature", "pressure"]) {
    for (const suffix of ["mean", "stderr", "tau_int", "blocks"]) {
      const name = `${quantity}_${suffix}`;
      if (summary[name]) expect(await shown(page.getByTestId(name), { dimensionless: summary[name].units === "1" }), name).toBe(summary[name].value);
      else await expect(page.getByText(`${quantity[0]!.toUpperCase()}${quantity.slice(1)}: uncertainty not available`)).toBeVisible();
    }
  }
}

test("T-M-D03 T-M-S05 the NVE results are the stored ones", async ({ page }) => {
  const aid = await runFromTheUi(page, "nve");
  const t = await thermo(aid);
  expect(t.rows).toHaveLength(800);
  await expect(table(page).locator("table")).toHaveAttribute("aria-rowcount", "801");
  expect(await shown(page.getByTestId("total_last"))).toBe(t.column("total").at(-1));

  const frames = (await raw.rows(aid, "positions.bsar")).shape[0]!;
  const last = chunks((await raw.rows(aid, "positions.bsar", frames - 1, 1)).values, 3);
  const cell = ((await raw.config(aid)) as unknown as { structure: { cell: number[] } }).structure.cell;
  const energy = await oracle<number>("lj_total", JSON.stringify(last), JSON.stringify(cell), "2.5", '"force_shift"');
  expect(Math.abs((await shown(page.getByTestId("potential_last"))) / energy - 1)).toBeLessThanOrEqual(1e-10);

  const summary = await summaryOf(aid);
  const drift = await shown(page.getByTestId("nve_max_energy_dev_over_max_e0_k0"), { dimensionless: true });
  expect(drift).toBe(summary.nve_max_energy_dev_over_max_e0_k0!.value);
  expect(drift).toBeLessThanOrEqual(1e-3);
  await summaryMatches(page, aid);
  for (const header of ["potential (ε)", "temperature (ε/kB)", "pressure (ε/σ³)", "px (m·σ/τ)"]) {
    await expect(table(page).getByRole("columnheader", { name: header })).toBeVisible();
  }
});

test("T-M-D03 the MC results have no time and no momentum", async ({ page }) => {
  const aid = await runFromTheUi(page, "mc");
  expect((await thermo(aid)).rows).toHaveLength(586);
  await expect(table(page).locator("table")).toHaveAttribute("aria-rowcount", "587");
  const acceptance = await shown(page.getByTestId("mc_acceptance"), { dimensionless: true });
  expect(acceptance).toBe((await summaryOf(aid)).mc_acceptance!.value);
  expect(acceptance).toBeGreaterThan(0);
  expect(acceptance).toBeLessThan(1);
  await summaryMatches(page, aid);
  // The one allowed mention is the sentence that says Monte Carlo does not follow time.
  await noText(page, /(?<!instead of following )time|momentum|kinetic|velocity/i);
});

test("T-M-D03 direct pairs and the Verlet list give the same total energy", async ({ page }) => {
  const s = await seed();
  const short = { ...NVE, sampler: { kind: "nve", dt: 0.002, steps: 200 }, sampling: { warmup_steps: 0, thermo_stride: 10, trajectory_stride: 50 } };
  const verlet = await apiRun(s, "md", short);
  const direct = await apiRun(s, "md", { ...short, neighbors: { kind: "direct" } });
  const { neighbors: a, ...first } = (await raw.config(verlet)) as unknown as Record<string, unknown>;
  const { neighbors: b, ...second } = (await raw.config(direct)) as unknown as Record<string, unknown>;
  expect(first).toEqual(second);
  expect(a).not.toEqual(b);

  const one = (await thermo(verlet)).column("total");
  const other = (await thermo(direct)).column("total");
  expect(one).toHaveLength(20);
  expect(other).toHaveLength(20);
  one.forEach((total, row) => expect(Math.abs(other[row]! / total - 1), `row ${row}`).toBeLessThanOrEqual(1e-10));

  await openView(page, direct, "Results");
  expect(await shown(page.getByTestId("total_last"))).toBe(other.at(-1));
});
