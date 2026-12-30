import { readFileSync } from "node:fs";
import { expect, test, type Page } from "@playwright/test";
import { api, unwrap } from "../../integration/helpers/api.ts";
import { DEFAULT_RAW, example, noText, raw, scfParameters, seedMolecule } from "./support/helpers.ts";

const catalog = JSON.parse(readFileSync(new URL("../../../packages/domain-core/data/basis-catalog.json", import.meta.url), "utf8")) as {
  entries: { name: string; sha256: string }[];
};

async function open(page: Page, projectId: string, basis: string): Promise<void> {
  await page.goto(`/quantum/projects/${projectId}/experiments/new`);
  await page.getByLabel("Basis", { exact: true }).selectOption(basis);
  // The method and the catalog entry are under Details.
  await page.getByText("Details", { exact: true }).click();
}

const value = (page: Page, section: string, label: string) =>
  page.locator(".ui-stack").filter({ has: page.getByRole("heading", { level: 3, name: section }) })
    .locator("dt", { hasText: new RegExp(`^${label.replace(/[()]/g, "\\$&")}$`) }).locator("xpath=following-sibling::dd[1]");

const submit = (page: Page) => page.getByRole("button", { name: "Run live", exact: true });
const recipes = async (projectId: string) => (await unwrap(api().getProject(projectId))).recipes.length;

test("T-Q-D02 T-Q-S03 designer shows catalog data and submits the basis by name", async ({ page }) => {
  const { projectId } = await seedMolecule(example("water.xyz"), "angstrom");
  await open(page, projectId, "6-31g");
  await expect(value(page, "Basis", "Basis functions (AO)")).toHaveText("13");
  await expect(value(page, "Basis", "Occupied orbitals")).toHaveText("5");
  await expect(value(page, "Two-electron integrals", "dense")).toHaveText("228488 bytes");
  const entry = catalog.entries.find((e) => e.name === "6-31g")!;
  await expect(value(page, "Basis", "SHA-256")).toHaveText(entry.sha256);
  await noText(page, /UHF|MP2|DFT/);

  const request = page.waitForRequest((r) => r.method() === "POST" && r.url().endsWith(`/projects/${projectId}/recipes`));
  await submit(page).click();
  const body = (await request).postDataJSON() as { parameters: { basis: object } };
  expect(body.parameters.basis).toEqual({ name: "6-31g" });
  await page.waitForURL(/\/quantum\/runs\//);
  const attemptId = new URL(page.url()).pathname.split("/").at(-1)!;
  expect((await raw.config(attemptId)).basis).toEqual(entry);
});

test("T-Q-D02 designer inputs the API refuses add no recipe", async () => {
  const { projectId, structureId } = await seedMolecule(example("water.xyz"), "angstrom");
  const good = scfParameters(DEFAULT_RAW);
  const before = await recipes(projectId);
  for (const parameters of [
    { ...good, basis: { name: "sto-3g", shells: [] } },
    { ...good, basis: { name: "def2-svp" } },
    { ...good, method: "uhf" },
  ]) {
    const reply = await api().createRecipe(projectId, { structureId, action: "scf", seed: 1, inputs: [], parameters });
    expect(reply.ok).toBe(false);
  }
  expect(await recipes(projectId)).toBe(before);
});

test("T-Q-D02 T-Q-S03 designer refuses more than 64 basis functions", async ({ page }) => {
  const { projectId, structureId } = await seedMolecule(example("h34_bohr.xyz"), "bohr");
  await open(page, projectId, "6-31g");
  await expect(value(page, "Basis", "Basis functions (AO)")).toHaveText("68");
  await expect(submit(page)).toHaveAttribute("aria-disabled", "true");
  await expect(page.getByText(/68 basis functions/).first()).toBeVisible();
  const reply = await api().createRecipe(projectId, {
    structureId, action: "scf", seed: 1, inputs: [], parameters: scfParameters({ ...DEFAULT_RAW, basis: "6-31g" }),
  });
  expect(reply.ok ? 201 : reply.error.status).toBe(422);
});

test("T-Q-D02 designer double click makes one job", async ({ page }) => {
  const { projectId } = await seedMolecule(example("h2.xyz"), "angstrom");
  await open(page, projectId, "sto-3g");
  const before = (await raw.jobs(projectId)).count;
  await submit(page).dblclick();
  await page.waitForURL(/\/quantum\/runs\//);
  expect((await raw.jobs(projectId)).count).toBe(before + 1);
});
