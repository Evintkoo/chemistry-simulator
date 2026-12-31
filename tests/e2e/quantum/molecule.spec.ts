import { execFileSync } from "node:child_process";
import { expect, test, type Locator, type Page } from "@playwright/test";
import { api, unwrap } from "../../integration/helpers/api.ts";
import { watchPage } from "../../integration/helpers/page.ts";
import { example, raw, seedMolecule, sha256, webglOff } from "./support/helpers.ts";

const ANGSTROM = 0.529177210903;

// Every control is used from the keyboard, so the same steps serve the run without a mouse.
async function press(locator: Locator): Promise<void> {
  await locator.focus();
  await locator.press("Enter");
}
const button = (page: Page, name: string) => page.getByRole("button", { name, exact: true });
// Without WebGL the viewer shows a read-only table of its own above the editor's.
const row = (page: Page, id: number) => page.locator(`tr[data-id="${id}"]`).last();

async function open(page: Page, projectId: string): Promise<void> {
  await page.goto(`/quantum/projects/${projectId}/structure`);
  await expect(page.getByRole("heading", { level: 1, name: "Molecule" })).toBeVisible();
}

async function importXyz(page: Page, text: string, units: string, charge: number): Promise<void> {
  await page.getByLabel("Units in the file").selectOption(units);
  await page.getByLabel("Charge of the file").fill(String(charge));
  await page.getByLabel("Multiplicity of the file").fill("1");
  await page.locator("input[type=file]").setInputFiles({ name: "molecule.xyz", mimeType: "text/plain", buffer: Buffer.from(text) });
  await press(button(page, "Use this structure"));
  await expect(page.getByText(/^Committed revision /)).toBeVisible();
}

async function revisions(projectId: string) {
  const project = await unwrap(api().getProject(projectId));
  const sorted = [...project.structures].sort((a, b) => a.createdAt.localeCompare(b.createdAt));
  return Promise.all(sorted.map((s) => unwrap(api().getStructure(s.id))));
}

const atomsOf = (revision: { structure: unknown }) => (revision.structure as { atoms: { id: number; xyz_bohr: number[] }[] }).atoms;

async function expectImportsH2(page: Page): Promise<void> {
  const project = await unwrap(api().createProject({ name: "molecule H2", edition: "quantum" }));
  await open(page, project.id);
  const text = example("h2.xyz");
  await importXyz(page, text, "angstrom", 0);
  const [committed] = await revisions(project.id);
  const z = atomsOf(committed!).map((a) => a.xyz_bohr[2]!);
  expect(Math.abs(z[0]! - -0.37 / ANGSTROM)).toBeLessThanOrEqual(1e-15);
  expect(Math.abs(z[1]! - 0.37 / ANGSTROM)).toBeLessThanOrEqual(1e-15);
  expect(await raw.original(committed!.id)).toBe(sha256(text));
  await press(row(page, 1));
  await press(row(page, 2));
  const bohr = Number(await page.locator("[data-value][data-unit=bohr]").getAttribute("data-value"));
  const angstrom = Number(await page.locator("[data-value][data-unit=angstrom]").getAttribute("data-value"));
  expect(Math.abs(bohr - 0.74 / ANGSTROM)).toBeLessThanOrEqual(1e-15);
  expect(Math.abs(angstrom - 0.74)).toBeLessThanOrEqual(1e-15);
}

test("T-Q-D01 T-Q-S02 molecule import, distance and original file", async ({ page }) => {
  const watched = watchPage(page);
  await expectImportsH2(page);
  watched.assertClean();
});

test("T-Q-D01 T-Q-S02 molecule without WebGL and without a mouse", async () => {
  const off = await webglOff();
  try {
    await expectImportsH2(off.page);
  } finally {
    await off.close();
  }
});

test("T-Q-D01 molecule water angle", async ({ page }) => {
  const project = await unwrap(api().createProject({ name: "molecule water", edition: "quantum" }));
  await open(page, project.id);
  await importXyz(page, example("water.xyz"), "angstrom", 0);
  // The second nucleus picked is the vertex: the oxygen.
  for (const id of [2, 1, 3]) await press(row(page, id));
  const shownAngle = Number(await page.locator("[data-value][data-unit=degrees]").getAttribute("data-value"));
  const [committed] = await revisions(project.id);
  const python = execFileSync("python3", ["-I", "-c",
    "import json,math,sys\n" +
    "o,a,b=[x['xyz_bohr'] for x in json.loads(sys.argv[1])]\n" +
    "u=[a[i]-o[i] for i in range(3)];v=[b[i]-o[i] for i in range(3)]\n" +
    "c=[u[1]*v[2]-u[2]*v[1],u[2]*v[0]-u[0]*v[2],u[0]*v[1]-u[1]*v[0]]\n" +
    "print(math.degrees(math.atan2(math.hypot(*c),sum(p*q for p,q in zip(u,v)))))",
    JSON.stringify(atomsOf(committed!))], { encoding: "utf8" });
  expect(Math.abs(shownAngle - Number(python))).toBeLessThanOrEqual(1e-10);
});

const nucleus = (id: number, z: number, at: number) => ({ id, z, xyz_bohr: [0, 0, at] as [number, number, number] });
const molecule = (second: { z: number; at: number }, charge: number, multiplicity: number) => ({
  schema: "structure.quantum/1" as const,
  atoms: [nucleus(1, 1, 0), nucleus(2, second.z, second.at)],
  charge, multiplicity,
});

const refused: { name: string; change(page: Page): Promise<void>; structure: ReturnType<typeof molecule> }[] = [
  { name: "nuclei 0.099 bohr apart", structure: molecule({ z: 1, at: 0.099 }, 0, 1),
    change: (page) => page.getByLabel("z of atom 2").fill(String(Number(example("h2.xyz").split("\n")[2]!.split(/\s+/)[3]) / ANGSTROM + 0.099)) },
  { name: "charge 1", structure: molecule({ z: 1, at: 1.4 }, 1, 1), change: (page) => page.getByLabel("Charge", { exact: true }).fill("1") },
  { name: "multiplicity 3", structure: molecule({ z: 1, at: 1.4 }, 0, 3),
    change: (page) => page.getByLabel("Spin multiplicity").fill("3") },
  { name: "Z 11", structure: molecule({ z: 11, at: 5 }, 0, 1), change: (page) => page.getByLabel("species of atom 2").fill("Na") },
];

for (const input of refused) {
  test(`T-Q-D01 molecule rejects ${input.name} in the form and in the API`, async ({ page }) => {
    const { projectId } = await seedMolecule(example("h2.xyz"), "angstrom");
    await open(page, projectId);
    await input.change(page);
    await expect(button(page, "Commit revision")).toHaveAttribute("aria-disabled", "true");
    const reply = await api().createStructure(projectId, { source: "inline", structure: input.structure, parentId: null });
    expect(reply.ok ? 201 : reply.error.status).toBe(422);
  });
}

test("T-Q-D01 molecule edit, undo, redo, autosave and conflict", async ({ page, context }) => {
  const { projectId } = await seedMolecule(example("h2.xyz"), "angstrom");
  await open(page, projectId);
  const cell = page.getByLabel("z of atom 2");
  const before = await cell.inputValue();
  await cell.fill("1.5");
  await press(button(page, "Undo"));
  await expect(cell).toHaveValue(before);
  await press(button(page, "Redo"));
  await expect(cell).toHaveValue("1.5");
  await page.waitForTimeout(3000);
  await page.reload();
  await expect(page.getByLabel("z of atom 2")).toHaveValue("1.5");

  const other = await context.newPage();
  await open(other, projectId);
  await expect(other.getByLabel("z of atom 2")).toHaveValue("1.5");
  await page.getByLabel("z of atom 2").fill("1.6");
  await expect(page.getByText("Saved")).toBeVisible();
  await other.getByLabel("z of atom 2").fill("1.7");
  await expect(button(other, "Use server draft")).toBeVisible();
  await expect(button(other, "Keep mine")).toBeVisible();
  await press(button(other, "Use server draft"));
  await expect(other.getByLabel("z of atom 2")).toHaveValue("1.6");
});

test("T-Q-D01 molecule charge, deletion and ids that never come back", async ({ page }) => {
  const project = await unwrap(api().createProject({ name: "molecule ids", edition: "quantum" }));
  await open(page, project.id);
  await importXyz(page, example("water.xyz"), "angstrom", -2);
  await expect(page.getByText("Electrons: 12")).toBeVisible();
  expect((await revisions(project.id))[0]!.structure).toMatchObject({ charge: -2 });
  await press(row(page, 3));
  await press(button(page, "Delete selected"));
  await press(button(page, "Add nucleus"));
  await press(button(page, "Commit revision"));
  await expect.poll(async () => (await revisions(project.id)).length).toBe(2);
  const [first, second] = await revisions(project.id);
  expect(second!.parentId).toBe(first!.id);
  expect(atomsOf(second!).map((a) => a.id)).toEqual([1, 2, 4]);
});
