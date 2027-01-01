import { chromium, expect, test, type Page } from "@playwright/test";
import { api, submit, settle, unwrap } from "../../integration/helpers/api.ts";
import { openRun, openView as openAnalysis } from "../../integration/helpers/page.ts";
import { baseUrl } from "../../integration/helpers/stack.ts";
import { apiRun, chunks, csvRows, downloaded, NVE, openView, RUN_MS, seed, summaryOf, tableRow } from "./runs.ts";
import { oracle, raw, shown, webglOff } from "./world.ts";

// The stage above has a player of its own; the measuring view is under Details.
const view = (page: Page) => page.getByRole("tabpanel", { name: "Trajectory" });
const slider = (page: Page) => view(page).getByRole("slider", { name: "Frame" });
const positionsTable = (page: Page) => page.getByRole("group", { name: "Positions" });
const step = (page: Page) => page.getByTestId("frame_step");

async function stored(aid: string, frame: number) {
  return {
    step: (await raw.rows(aid, "steps.bsar", frame, 1)).values[0]!,
    positions: chunks((await raw.rows(aid, "positions.bsar", frame, 1)).values, 3),
    images: chunks((await raw.rows(aid, "images.bsar", frame, 1)).values, 3),
  };
}

async function frameCsv(page: Page): Promise<number[][]> {
  const file = await downloaded(page, view(page).getByRole("button", { name: "Download CSV" }));
  return csvRows(file.bytes.toString());
}

test("T-M-D04 T-M-S06 T-M-A17 the viewer shows the stored frames", async ({ page, browserName }) => {
  const s = await seed();
  const aid = await apiRun(s, "md", NVE);
  await openView(page, aid, "Trajectory");
  await expect(slider(page)).toHaveAttribute("aria-valuetext", "Frame 1 of 160");

  for (const frame of [0, 79, 159]) {
    await slider(page).fill(String(frame));
    const want = await stored(aid, frame);
    await expect(step(page)).toHaveAttribute("data-value", String(want.step));
    expect(await shown(step(page))).toBe(want.step);
    for (const id of [1, 256]) {
      expect(await tableRow(positionsTable(page), id)).toEqual([id, ...want.positions[id - 1]!]);
    }
  }

  const last = await stored(aid, 159);
  const summary = await summaryOf(aid);
  expect(await shown(page.getByTestId("frame_time"))).toBe(last.step * summary.dt!.value);
  const cell = [summary.cell_x!.value, summary.cell_y!.value, summary.cell_z!.value];

  // Without a wrapped atom and a pair across the boundary this scenario could not fail.
  const wrapped = last.images.findIndex((image) => image.some((n) => n !== 0));
  expect(wrapped, "an atom with a non-zero image").toBeGreaterThanOrEqual(0);
  const partner = last.positions.findIndex((p) => Math.abs(p[0]! - last.positions[0]![0]!) > cell[0]! / 2);
  expect(partner, "a pair with |dx| > L/2").toBeGreaterThan(0);

  const ids = last.positions.map((_, i) => i + 1);
  expect(await frameCsv(page)).toEqual(ids.map((id) => [id, ...last.positions[id - 1]!]));

  await page.getByLabel("First atom").fill("1");
  await page.getByLabel("Second atom").fill(String(partner + 1));
  const a = last.positions[0]!;
  const b = last.positions[partner]!;
  await page.getByLabel("Distance mode").selectOption("euclidean");
  expect(await shown(page.getByTestId("distance"))).toBeCloseTo(Math.hypot(b[0]! - a[0]!, b[1]! - a[1]!, b[2]! - a[2]!), 12);
  await page.getByLabel("Distance mode").selectOption("minimum_image");
  const periodic = await oracle<number>("periodic_distance", JSON.stringify(a), JSON.stringify(b), JSON.stringify(cell));
  await expect.poll(async () => Math.abs((await shown(page.getByTestId("distance"))) / periodic - 1)).toBeLessThanOrEqual(1e-12);

  await page.getByRole("checkbox", { name: "Show atoms leaving the box" }).check();
  const unwrapped = last.positions.map((p, i) => p.map((x, axis) => x + last.images[i]![axis]! * cell[axis]!));
  expect(await tableRow(positionsTable(page), wrapped + 1)).toEqual([wrapped + 1, ...unwrapped[wrapped]!]);
  expect(await frameCsv(page)).toEqual(ids.map((id) => [id, ...unwrapped[id - 1]!]));

  await test.step("the last seek wins", async () => {
    await slider(page).fill("0");
    await slider(page).fill("159");
    await expect(step(page)).toHaveAttribute("data-value", String(last.step));
  });

  await test.step("reload keeps the frame and the toggles", async () => {
    await page.reload();
    await openAnalysis(page, "Trajectory");
    await expect(slider(page)).toHaveValue("159");
    await expect(page.getByRole("checkbox", { name: "Show atoms leaving the box" })).toBeChecked();
    await expect(page.getByLabel("Distance mode")).toHaveValue("minimum_image");
  });

  await test.step("without WebGL the projection and the table give the same values", async () => {
    if (browserName !== "chromium") return;
    const browser = await chromium.launch({ args: webglOff.args });
    try {
      const flat = await browser.newPage({ baseURL: baseUrl });
      await flat.goto(`${baseUrl}/materials/runs/${aid}?view=trajectory&frame=159`);
      await expect(view(flat).getByText("3D view is not available in this browser.")).toBeVisible(); // The stage above says the same of itself. await expect(flat.getByText("3D view is not available in this browser.")).toHaveCount(2);
      await expect(step(flat)).toHaveAttribute("data-value", String(last.step));
      expect(await tableRow(positionsTable(flat), 256)).toEqual([256, ...last.positions[255]!]);
    } finally {
      await browser.close();
    }
  });
});

test("T-M-D04 the frames of a cancelled run are marked Partial", async ({ page }) => {
  const s = await seed();
  const parameters = { ...NVE, sampler: { kind: "nve", dt: 0.002, steps: 1_000_000 }, sampling: { warmup_steps: 0, thermo_stride: 100, trajectory_stride: 100 } };
  const { attempt } = await submit(s.pid, { structureId: s.structureId, action: "md", seed: 1, parameters, inputs: [] });
  await expect.poll(async () => (await unwrap(api().getAttempt(attempt.id))).progress?.step ?? 0, { timeout: RUN_MS }).toBeGreaterThan(1000);
  await unwrap(api().cancelAttempt(attempt.id));
  expect((await settle(attempt.id, RUN_MS)).state).toBe("cancelled");
  await openView(page, attempt.id, "Trajectory");
  await expect(page.getByRole("region", { name: "Frame" }).getByText(/^◐?Partial$/).first()).toBeVisible();
});

test("T-M-A17 a corrupted positions file is refused and nothing is drawn", async ({ page }) => {
  const s = await seed();
  const aid = await apiRun(s, "md", NVE);
  await raw.corrupt(aid, "positions.bsar");
  await openRun(page, "materials", aid);
  const refused = page.waitForResponse((r) => /\/api\/v1\/artifacts\/[^/]+\/data/.test(r.url()) && r.status() === 500);
  await openAnalysis(page, "Trajectory");
  expect(((await (await refused).json()) as { code: string }).code).toBe("integrity");
  await expect(view(page).getByRole("alert")).toContainText("integrity");
  await expect(view(page).locator("canvas")).toHaveCount(0);
  await expect(positionsTable(page)).toHaveCount(0);
});
