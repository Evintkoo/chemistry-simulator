// Q-D04: what the field view shows against the raw field and against PySCF.
import { readFileSync } from "node:fs";
import { expect, test, type Locator, type Page } from "@playwright/test";
import { watchPage } from "../../integration/helpers/page.ts";
import { raw, shown, webglOff } from "./support/helpers.ts";
import { fieldRun, scfRun, type ScfRun } from "./support/runs.ts";

const fixture = (name: string) =>
  JSON.parse(readFileSync(new URL(`../../../fixtures/reference/quantum/pyscf/${name}.json`, import.meta.url), "utf8"));
const reference = fixture("field-h2") as { case: string; grid: Grid; rho: number[]; orbitals: number[][] };
const h2 = fixture("h2-sto3g") as { atoms: { z: number; xyz_bohr: number[] }[] };

type Grid = { origin: number[]; axes: number[][]; shape: number[] };

const box = (spacing: number, points: number): Grid => {
  const middle = [0, 1, 2].map((d) => (h2.atoms[0]!.xyz_bohr[d]! + h2.atoms[1]!.xyz_bohr[d]!) / 2);
  return {
    origin: middle.map((c) => c - 6),
    axes: [[spacing, 0, 0], [0, spacing, 0], [0, 0, spacing]],
    shape: [points, points, points],
  };
};
const determinant = ([a, b, c]: number[][]) =>
  a![0]! * (b![1]! * c![2]! - b![2]! * c![1]!) - a![1]! * (b![0]! * c![2]! - b![2]! * c![0]!) + a![2]! * (b![0]! * c![1]! - b![1]! * c![0]!);

const open = async (page: Page, run: ScfRun, field: string, search = "") => {
  await page.goto(`/quantum/runs/${run.attemptId}?view=fields&field=${field}${search}`);
  await expect(page.getByRole("img", { name: "Field slice" })).toBeVisible();
};
const value = (page: Page, row: "integral" | "min" | "max"): Locator => page.locator(`tr[data-row=${row}] [data-value]`);
const meshes = (page: Page) => page.locator("[data-mesh]");
const triangles = async (page: Page, id: string) => Number(await page.locator(`[data-mesh="${id}"]`).getAttribute("data-triangles"));
const bounds = async (page: Page, id: string) =>
  JSON.parse((await page.locator(`[data-mesh="${id}"]`).getAttribute("data-bounds"))!) as { min: number[]; max: number[] };
const downloaded = async (page: Page, button: string) => {
  const [file] = await Promise.all([page.waitForEvent("download"), page.getByRole("button", { name: button }).click()]);
  return { name: file.suggestedFilename(), bytes: readFileSync((await file.path())!) };
};
const PNG = Buffer.from([0x89, 0x50, 0x4e, 0x47]);

let run: ScfRun;
test.beforeAll(async () => {
  run = await scfRun({ atoms: h2.atoms });
});

test("T-Q-D04 T-Q-S06 T-Q-A17 field grid", async ({ page }) => {
  expect(reference.case).toBe("h2-sto3g");
  const watch = watchPage(page);
  const cases = [
    { quantity: "density" as const, orbital: 1, expected: reference.rho, units: "bohr^-3", integral: "1" },
    { quantity: "orbital" as const, orbital: 1, expected: reference.orbitals[0]!, units: "bohr^-3/2", integral: "bohr^3/2" },
    { quantity: "orbital" as const, orbital: 2, expected: reference.orbitals[1]!, units: "bohr^-3/2", integral: "bohr^3/2" },
  ];
  const errors: number[] = [];
  for (const c of cases) {
    const field = await fieldRun(run, { quantity: c.quantity, orbital: c.orbital, grid: reference.grid });
    const got = (await raw.rows(field, "field.bsar")) as Float64Array;
    expect(got.length).toBe(c.expected.length);
    // An orbital's overall sign is arbitrary.
    const sign = c.quantity === "density" ? 1 : Math.sign(got.reduce((sum, v, i) => sum + v * c.expected[i]!, 0));
    const error = Math.max(...Array.from(got, (v, i) => Math.abs(sign * v - c.expected[i]!) / Math.max(1, Math.abs(c.expected[i]!))));
    expect(error).toBeLessThanOrEqual(1e-6);
    errors.push(error);

    await open(page, run, field);
    const panel = page.getByRole("region", { name: "Field data" });
    await expect(value(page, "min")).toHaveAttribute("data-unit", c.units);
    await expect(value(page, "integral")).toHaveAttribute("data-unit", c.integral);
    await expect(panel).toContainText(`(${reference.grid.origin.join(", ")}) bohr`);
    await expect(panel).toContainText(reference.grid.shape.join(" x "));
    for (const axis of reference.grid.axes) await expect(panel).toContainText(`(${axis.join(", ")})`);
  }

  const distances: number[] = [];
  for (const grid of [box(0.4, 31), box(0.2, 61)]) {
    const field = await fieldRun(run, { quantity: "density", orbital: 1, grid });
    const values = (await raw.rows(field, "field.bsar")) as Float64Array;
    const expected = values.reduce((sum, v) => sum + v, 0) * Math.abs(determinant(grid.axes));
    await open(page, run, field);
    const integral = await shown(value(page, "integral"));
    expect(integral).toBeCloseTo(expected, 12);
    distances.push(Math.abs(integral - 2));
  }
  expect(distances[1]!).toBeLessThan(distances[0]!);
  expect(distances[1]!).toBeLessThanOrEqual(0.02);
  await test.info().attach("observed", { body: JSON.stringify({ fieldErrors: errors, integralErrors: distances }) });
  watch.assertClean();
});

test("T-Q-A18 field surfaces", async ({ page }) => {
  const grid = box(0.4, 31);
  const at = (i: number) => [Math.floor(i / 961), Math.floor(i / 31) % 31, i % 31].map((n, d) => grid.origin[d]! + n * 0.4);
  const density = await fieldRun(run, { quantity: "density", orbital: 1, grid });
  const bonding = await fieldRun(run, { quantity: "orbital", orbital: 1, grid });
  const antibonding = await fieldRun(run, { quantity: "orbital", orbital: 2, grid });
  const rho = (await raw.rows(density, "field.bsar")) as Float64Array;
  const psi = (await raw.rows(antibonding, "field.bsar")) as Float64Array;
  const jobs = async () => (await raw.jobs(run.projectId)).count;

  await open(page, run, antibonding);
  await expect(meshes(page)).toHaveCount(2);
  const plus = await bounds(page, "+");
  const weight = psi.reduce((sum, v) => sum + Math.max(v, 0), 0);
  const centre = psi.reduce((sum, v, i) => sum + Math.max(v, 0) * at(i)[2]!, 0) / weight;
  const middle = grid.origin[2]! + 6;
  expect(Math.sign((plus.min[2]! + plus.max[2]!) / 2 - middle)).toBe(Math.sign(centre - middle));
  await open(page, run, bonding);
  await expect(meshes(page)).toHaveCount(1);

  await open(page, run, density);
  await expect(meshes(page)).toHaveCount(1);
  const before = await jobs();
  const counts: number[] = [];
  // 0.02 is what the page starts with, so it is asked for second: only a change reaches the URL.
  for (const iso of [0.05, 0.02]) {
    await page.getByLabel("Isovalue (per bohr³)").fill(String(iso));
    await expect(page).toHaveURL(new RegExp(`iso=${iso}`));
    await expect(meshes(page)).toHaveCount(1);
    await expect.poll(async () => {
      const mesh = await bounds(page, "density");
      const inside = [...rho.keys()].filter((i) => rho[i]! >= iso).map(at);
      return Math.max(...[0, 1, 2].flatMap((d) => [
        Math.abs(mesh.min[d]! - Math.min(...inside.map((p) => p[d]!))),
        Math.abs(mesh.max[d]! - Math.max(...inside.map((p) => p[d]!))),
      ]));
    }).toBeLessThanOrEqual(0.4);
    counts.push(await triangles(page, "density"));
  }
  expect(counts[0]).not.toBe(counts[1]);
  expect(await jobs()).toBe(before);

  // The readout and the CSV of each plane against the raw values.
  const index = (i: number, j: number, k: number) => (i * 31 + j) * 31 + k;
  for (const axis of [0, 1, 2]) {
    await open(page, run, density, `&axis=${axis}&slice=15`);
    const plane = (row: number, column: number) =>
      axis === 0 ? index(15, row, column) : axis === 1 ? index(row, 15, column) : index(row, column, 15);
    const canvas = page.getByRole("img", { name: "Field slice" });
    await canvas.focus();
    let [row, column] = [0, 0];
    for (const [down, right] of [[0, 0], [15, 15], [20, 7]]) {
      for (; row < down!; row += 1) await canvas.press("ArrowDown");
      for (; row > down!; row -= 1) await canvas.press("ArrowUp");
      for (; column < right!; column += 1) await canvas.press("ArrowRight");
      for (; column > right!; column -= 1) await canvas.press("ArrowLeft");
      await expect(page.getByTestId("readout").locator("[data-value]")).toHaveAttribute("data-value", String(rho[plane(down!, right!)]));
    }
    const csv = await downloaded(page, "Download slice values (CSV)");
    expect(csv.name).toBe(`${density}-slice-${"xyz"[axis]}16.csv`);
    const values = csv.bytes.toString("utf8").trimEnd().split("\r\n").slice(1).map((line) => Number(line.split(",")[3]));
    expect(values).toEqual(Array.from({ length: 961 }, (_, n) => rho[plane(Math.floor(n / 31), n % 31)]));
  }
  expect((await downloaded(page, "Save slice picture")).bytes.subarray(0, 4)).toEqual(PNG);
  expect((await downloaded(page, "Save surface picture")).bytes.subarray(0, 4)).toEqual(PNG);

  const flat = await webglOff();
  try {
    await open(flat.page, run, density);
    // The stage and the field view each draw the run, and each says it draws flat.
    await expect(flat.page.getByText("3D view is not available in this browser.")).toHaveCount(2);
    await expect(value(flat.page, "integral")).toBeVisible();
    await expect(flat.page.getByTestId("readout").locator("[data-value]")).toHaveAttribute("data-value", String(rho[index(0, 0, 15)]));
  } finally {
    await flat.close();
  }

  await raw.corrupt(density, "field.bsar");
  const refused = page.waitForResponse((r) => r.url().includes("/data?") && r.status() === 500);
  await page.goto(`/quantum/runs/${run.attemptId}?view=fields&field=${density}`);
  expect((await (await refused).json()).code).toBe("integrity");
  await expect(page.getByRole("alert")).toContainText("integrity");
  await expect(meshes(page)).toHaveCount(0);
  await test.info().attach("observed", { body: JSON.stringify({ triangles: counts }) });
});
