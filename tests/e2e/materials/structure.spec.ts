import { readFileSync, mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { chromium, expect, test, type Page } from "@playwright/test";
import { api, newProject, unwrap } from "../../integration/helpers/api.ts";
import { baseUrl, engineExec } from "../../integration/helpers/stack.ts";
import { raw, webglOff } from "./world.ts";

type Solid = {
  cell: number[];
  atoms: { ids: number[]; positions: number[][]; images: number[][] };
  provenance: { kind: string; params: Record<string, unknown> };
};

const fixture = (name: string): string => fileURLToPath(new URL(`fixtures/${name}`, import.meta.url));
const button = (page: Page, name: string) => page.getByRole("button", { name, exact: true });
const atomCount = (page: Page) => page.getByTestId("atom-count");

const revisions = async (pid: string) =>
  [...(await unwrap(api().getProject(pid))).structures].sort((a, b) => a.createdAt.localeCompare(b.createdAt));

/** Commits and returns the new revision as the database holds it. */
async function commit(page: Page, pid: string): Promise<Solid & { id: string; parentId: string | null }> {
  const before = (await revisions(pid)).length;
  await button(page, "Commit revision").click();
  await expect.poll(async () => (await revisions(pid)).length).toBe(before + 1);
  const newest = (await revisions(pid)).at(-1)!;
  return { ...(await raw.structure(newest.id) as unknown as Solid), id: newest.id, parentId: newest.parentId };
}

async function open(page: Page, pid: string): Promise<void> {
  await page.goto(`${baseUrl}/materials/projects/${pid}/structure`);
  await expect(page.getByRole("heading", { level: 1, name: "Structure" })).toBeVisible();
}

async function generate(page: Page, kind: "sc" | "bcc" | "fcc", cells: number): Promise<void> {
  await page.getByLabel("Lattice", { exact: true }).selectOption(kind);
  for (const axis of ["x", "y", "z"]) await page.getByLabel(`Replicas ${axis}`).fill(String(cells));
  await page.getByLabel("Density (atoms per σ³)").fill("0.8");
  await button(page, "Generate").click();
}

const byId = (s: Solid) => new Map(s.atoms.ids.map((id, i) => [id, s.atoms.positions[i]!]));

/** An independent reading of an extended XYZ file, wrapped into its orthorhombic cell. */
function parseExtxyz(path: string): number[][] {
  const [head, comment, ...rows] = readFileSync(path, "utf8").trim().split("\n");
  const lattice = /Lattice="([^"]+)"/.exec(comment!)![1]!.split(/\s+/).map(Number);
  const cell = [lattice[0]!, lattice[4]!, lattice[8]!];
  expect(rows).toHaveLength(Number(head));
  return rows.map((row) => row.trim().split(/\s+/).slice(1).map((text, a) => {
    const x = Number(text);
    return x - cell[a]! * Math.floor(x / cell[a]!);
  }));
}

async function expectJourney(page: Page): Promise<void> {
  const pid = (await newProject("materials")).id;
  await open(page, pid);

  await test.step("FCC 4x4x4 has the engine's positions", async () => {
    await generate(page, "fcc", 4);
    await expect(atomCount(page)).toHaveAttribute("data-value", "256");
    const saved = await commit(page, pid);
    expect(saved.atoms.ids).toEqual(Array.from({ length: 256 }, (_, i) => i + 1));
    for (const edge of saved.cell) expect(Math.abs(edge / Math.cbrt(320) - 1)).toBeLessThanOrEqual(1e-15);
    const dir = mkdtempSync(join(tmpdir(), "bmat-build-"));
    try {
      const out = join(dir, "s.json");
      const built = await engineExec(
        ["bmat", "build", "--lattice", "fcc", "--replicas", "4,4,4", "--density", "0.8", "--mass", "1", "--out", "s.json"],
        { get: { "s.json": out } },
      );
      expect(built.code).toBe(0);
      const engine = byId(JSON.parse(readFileSync(out, "utf8")) as Solid);
      for (const [id, position] of byId(saved)) {
        position.forEach((x, a) => expect(Math.abs(x - engine.get(id)![a]!)).toBeLessThanOrEqual(1e-12));
      }
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  });

  await test.step("deleting atom 7 makes a revision of 255 atoms", async () => {
    const parent = (await revisions(pid)).at(-1)!.id;
    await page.locator('tr[data-id="7"]').first().click();
    await button(page, "Delete atom").click();
    await expect(atomCount(page)).toHaveAttribute("data-value", "255");
    const saved = await commit(page, pid);
    expect(saved.atoms.ids).toHaveLength(255);
    expect(saved.atoms.ids).not.toContain(7);
    expect(saved.parentId).toBe(parent);
    expect(saved.provenance).toMatchObject({ kind: "vacancy", params: { removed_id: 7 } });
  });

  await test.step("SC 3 gives 27 atoms, BCC 3 gives 54", async () => {
    await generate(page, "sc", 3);
    await expect(atomCount(page)).toHaveAttribute("data-value", "27");
    await generate(page, "bcc", 3);
    await expect(atomCount(page)).toHaveAttribute("data-value", "54");
  });

  await test.step("an extended XYZ file is imported as written", async () => {
    await page.locator('input[type="file"]').setInputFiles(fixture("lj_8.extxyz"));
    await expect(page.getByTestId("preview-count")).toHaveAttribute("data-value", "8");
    const before = (await revisions(pid)).length;
    await button(page, "Use this structure").click();
    await expect.poll(async () => (await revisions(pid)).length).toBe(before + 1);
    const saved = await raw.structure((await revisions(pid)).at(-1)!.id) as unknown as Solid;
    expect(saved.atoms.positions).toEqual(parseExtxyz(fixture("lj_8.extxyz")));
  });

  await test.step("bad files add no revision", async () => {
    const before = (await revisions(pid)).length;
    await page.locator('input[type="file"]').setInputFiles(fixture("short_count.xyz"));
    await expect(page.getByRole("alert").first()).toContainText(/line \d+/);
    // A plain XYZ file is asked for its cell before anything else about it is judged.
    for (const axis of ["x", "y", "z"]) await page.getByLabel(`Import cell ${axis}`).fill("5");
    await page.locator('input[type="file"]').setInputFiles(fixture("two_species.xyz"));
    await expect(page.getByRole("alert").first()).toContainText(/species/);
    for (const axis of ["x", "y", "z"]) await page.getByLabel(`Import cell ${axis}`).fill("");
    expect(await revisions(pid)).toHaveLength(before);
  });

  await test.step("plain XYZ needs the cell fields", async () => {
    await page.locator('input[type="file"]').setInputFiles(fixture("lj_4.xyz"));
    await expect(page.getByText(/give the cell/).first()).toBeVisible();
    for (const [axis, edge] of [["x", "5"], ["y", "6"], ["z", "7"]] as const) await page.getByLabel(`Import cell ${axis}`).fill(edge);
    await page.locator('input[type="file"]').setInputFiles(fixture("lj_4.xyz"));
    await button(page, "Use this structure").click();
    await expect.poll(async () => (await raw.structure((await revisions(pid)).at(-1)!.id) as unknown as Solid).cell).toEqual([5, 6, 7]);
  });

  await test.step("an uncommitted draft survives a reload, and two tabs conflict", async () => {
    await expect(atomCount(page)).toHaveAttribute("data-value", "4");
    await page.getByLabel("x of atom 1", { exact: true }).fill("0.25");
    await expect(page.getByText("Saved", { exact: true })).toBeVisible();
    await page.waitForTimeout(3000);
    await page.reload();
    await expect(page.getByLabel("x of atom 1", { exact: true })).toHaveValue("0.25");

    const second = await page.context().newPage();
    await open(second, pid);
    await page.getByLabel("x of atom 1", { exact: true }).fill("0.3");
    await expect(page.getByText("Saved", { exact: true })).toBeVisible();
    await second.getByLabel("x of atom 1", { exact: true }).fill("0.35");
    await expect(button(second, "Use server draft")).toBeVisible();
    await expect(button(second, "Keep mine")).toBeVisible();
    await button(second, "Use server draft").click();
    await expect(second.getByLabel("x of atom 1", { exact: true })).toHaveValue("0.3");
    await second.close();
  });

  await test.step("51 edits then 50 undos leaves the first edit", async () => {
    await page.reload();
    const field = page.getByLabel("x of atom 1", { exact: true });
    for (let k = 1; k <= 51; k++) await field.fill(String(k / 1000));
    for (let k = 0; k < 50; k++) await button(page, "Undo").click();
    await expect(field).toHaveValue("0.001");
  });
}

test("T-M-D01 T-M-S02 structure lab: lattices, vacancy, import and draft", async ({ page }) => {
  await expectJourney(page);
});

test("T-M-D01 structure lab with WebGL disabled", async () => {
  const browser = await chromium.launch(webglOff);
  try {
    // A context of its own: the journey opens a second tab, which `browser.newPage()` does not allow.
    const page = await (await browser.newContext({ baseURL: baseUrl })).newPage();
    await expectJourney(page);
    await expect(page.getByText("3D view is not available in this browser.")).toBeVisible();
  } finally {
    await browser.close();
  }
});
