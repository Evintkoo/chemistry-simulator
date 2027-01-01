import { randomUUID } from "node:crypto";
import { cpSync, mkdtempSync, readFileSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { expect, test, type Page } from "@playwright/test";
import type { ReferenceRow } from "@bstudio/contracts";
import { api, newProject, settle, submit, unwrap } from "../../integration/helpers/api.ts";
import { openRun, openView as openAnalysis } from "../../integration/helpers/page.ts";
import { baseUrl, engineExec, setReferences } from "../../integration/helpers/stack.ts";
import { referenceRows } from "./references.ts";
import { NVE, seed, tableRow } from "./runs.ts";

const FIXTURES = fileURLToPath(new URL("../../../fixtures/reference/materials", import.meta.url));

const digest = async (): Promise<string> =>
  (await unwrap(api().capabilities())).editions.find((e) => e.edition === "materials")!.workerDigest;
const materialsRows = async (): Promise<ReferenceRow[]> =>
  (await unwrap(api().capabilities())).references.filter((r) => r.gate.startsWith("M-"));

/** `bmat verify` on a copy of the fixtures, after `change` has edited the copy. */
async function verify(change: (dir: string) => void = () => {}): Promise<ReferenceRow[]> {
  const dir = mkdtempSync(join(tmpdir(), "fixtures-"));
  cpSync(FIXTURES, dir, { recursive: true });
  change(dir);
  const done = await engineExec(
    ["bmat", "verify", "--suite", "lj-nist", "--fixtures", "fixtures", "--json", "--worker-digest", await digest()],
    { put: { fixtures: dir } },
  );
  return referenceRows(done.stdout);
}

function edit(path: string, from: string, to: string): void {
  const text = readFileSync(path, "utf8");
  if (!text.includes(from)) throw new Error(`${path} does not hold ${from}`);
  writeFileSync(path, text.replace(from, to));
}

async function load(rows: ReferenceRow[]): Promise<void> {
  const file = join(mkdtempSync(join(tmpdir(), "references-")), "references.json");
  writeFileSync(file, JSON.stringify(rows));
  await setReferences(file);
}

async function open(page: Page): Promise<void> {
  await page.goto(`${baseUrl}/materials/reference`);
  await openChecks(page);
  await expect(page.getByRole("heading", { level: 1, name: "Materials reference" })).toBeVisible();
}

async function pageShows(page: Page, rows: ReferenceRow[]): Promise<void> {
  const lines = page.getByRole("table", { name: "Reference checks" }).locator("tbody tr");
  await expect(lines).toHaveCount(rows.length);
  for (const row of rows) {
    const status = { pass: "Passed", fail: "Failed", not_run: "Not run" }[row.status];
    // The page lists them as the database orders them, so each row is found by what it says.
    const line = lines.filter({ hasText: row.gate }).filter({ hasText: row.datasetVersion }).filter({ hasText: row.inputSha256 });
    await expect(line.locator("td")).toHaveText(
      [row.gate, row.datasetVersion, status, row.measured === null ? "—" : String(row.measured), String(row.tolerance), `${row.citation} ${row.inputSha256}`],
    );
  }
}

/** The rows are folded away while every check passes. */
const openChecks = (page: Page) => page.locator("details", { has: page.getByText("All checks", { exact: true }) })
  .first().evaluate((d) => { (d as HTMLDetailsElement).open = true; });

test("T-M-D08 T-M-S17 the shipped references are shown and pass @shipped", async ({ page }) => {
  const rows = await materialsRows();
  expect(rows.length).toBeGreaterThan(0);
  const worker = await digest();
  for (const row of rows) expect([row.status, row.engineDigest], row.gate).toEqual(["pass", worker]);
  await open(page);
  await pageShows(page, rows);
});

test("T-M-D08 the verification can fail @dev-stack", async () => {
  const good = await verify();
  expect(good.filter((r) => r.status !== "pass")).toEqual([]);

  const nist = await verify((dir) => edit(join(dir, "nist", "cuboid.json"), '"-4.3515E+03"', '"-4.4515E+03"'));
  const failed = nist.filter((r) => r.status === "fail");
  expect(failed.length).toBeGreaterThan(0);
  for (const row of failed) expect(row.measured!).toBeGreaterThan(row.tolerance);

  const convention = await verify((dir) => {
    // 256 atoms: pairs lie between the two cutoffs. The two-atom cases have none there, so theirs changes nothing.
    const path = join(dir, "lammps", "fcc256_truncate_rc2.5.json");
    const fixture = JSON.parse(readFileSync(path, "utf8")) as { convention: { cutoff: number } };
    fixture.convention.cutoff = 3;
    writeFileSync(path, JSON.stringify(fixture));
  });
  expect(convention.filter((r) => r.status === "fail").length).toBeGreaterThan(0);
});

test("T-M-D08 T-M-S17 loaded rows are shown, and a failed one blocks submitting @dev-stack", async ({ page }) => {
  const good = await verify();
  const bad = await verify((dir) => edit(join(dir, "nist", "cuboid.json"), '"-4.3515E+03"', '"-4.4515E+03"'));
  const s = await seed();
  const recipe = await unwrap(api().createRecipe(s.pid, { structureId: s.structureId, action: "md", seed: 1, parameters: NVE, inputs: [] }));
  const send = () => api().submitJob(s.pid, { recipeId: recipe.id }, { idempotencyKey: randomUUID() });
  try {
    await load(good);
    await open(page);
    await pageShows(page, good);

    await page.getByRole("button", { name: "Start tutorial" }).click();
    await page.waitForURL(/\/materials\/projects\/[^/]+\/experiments\/new/);
    const project = await unwrap(api().getProject(new URL(page.url()).pathname.split("/")[3]!));
    expect(project.structures.map((r) => r.atomCount)).toEqual([256]);

    await load(bad);
    await open(page);
    await expect(page.getByRole("table", { name: "Reference checks" }).getByText("Failed").first()).toBeVisible();
    await page.goto(`${baseUrl}/materials/projects/${s.pid}/experiments/new`);
    const run = page.getByRole("button", { name: "Run live", exact: true });
    await expect(run).toHaveAttribute("aria-disabled", "true");
    await expect(page.getByText("Reference check failed for this worker")).toBeVisible();
    const refused = await send();
    expect(refused.ok ? "accepted" : [refused.error.status, refused.error.code]).toEqual([422, "unsupported"]);

    await load(good);
    expect((await send()).ok).toBe(true);
  } finally {
    await setReferences(null);
  }
});

test("T-M-D08 the downloaded two-particle example gives the analytic pair", async ({ page }) => {
  await open(page);
  const dir = mkdtempSync(join(tmpdir(), "example-"));
  const save = async (name: string) => {
    const [download] = await Promise.all([page.waitForEvent("download"), page.getByRole("link", { name, exact: true }).click()]);
    await download.saveAs(join(dir, name));
    return join(dir, name);
  };
  const structureFile = await save("two-particle.extxyz");
  const example = JSON.parse(readFileSync(await save("two-particle.json"), "utf8")) as {
    recipe: { action: "relax"; seed: number; parameters: Record<string, unknown> };
  };

  const pid = (await newProject("materials")).id;
  await page.goto(`${baseUrl}/materials/projects/${pid}/structure`);
  await page.locator('input[type="file"]').setInputFiles(structureFile);
  await page.getByRole("button", { name: "Use this structure" }).click();
  await expect.poll(async () => (await unwrap(api().getProject(pid))).structures.length).toBe(1);
  const structureId = (await unwrap(api().getProject(pid))).structures[0]!.id;
  const { attempt } = await submit(pid, { structureId, ...example.recipe, inputs: [] });
  expect((await settle(attempt.id, 300_000)).state).toBe("succeeded");

  await openRun(page, "materials", attempt.id);
  const energy = page.getByRole("group", { name: "Final potential energy" }).locator(".ui-stat-value");
  await expect(energy).toContainText("ε");
  expect(Math.abs(Number(await energy.getAttribute("title")) + 1)).toBeLessThanOrEqual(1e-10);
  await openAnalysis(page, "Relaxation");
  const positions = page.getByRole("group", { name: "Relaxation final positions" });
  const [, ...first] = await tableRow(positions, 1);
  const [, ...second] = await tableRow(positions, 2);
  const separation = Math.hypot(...first.map((x, axis) => second[axis]! - x));
  expect(Math.abs(separation - 2 ** (1 / 6))).toBeLessThanOrEqual(1e-8);
});
