// Q-D08: what a run and a comparison say about the model behind a number.
import { expect, test } from "@playwright/test";
import { api, settle } from "../../integration/helpers/api.ts";
import { noText, raw, shown, submitScf } from "./support/helpers.ts";
import { H2, scfRun } from "./support/runs.ts";

const FORBIDDEN = /UHF|MP2|DFT|excitation|band gap/i;

test("T-Q-D08 interpretation", async ({ page }) => {
  const first = await scfRun(H2);
  await page.goto(`/quantum/runs/${first.attemptId}?view=energy`);
  const main = page.getByRole("main");
  await expect(main).toContainText("RHF");
  await expect(main).toContainText("STO-3G");
  const listed = await api().listArtifacts(first.attemptId);
  if (!listed.ok) throw new Error(listed.error.message);
  // The page says some of the engine's short phrases as whole sentences instead.
  const sentences: Record<string, string> = {
    "gas phase": "Gas-phase", "fixed nuclei": "fixed nuclei", nonrelativistic: "without relativistic effects",
    "restricted Hartree-Fock without correlation": "electron correlation is not included", "finite basis": "Finite STO-3G or 6-31G basis",
  };
  for (const limitation of listed.value.manifest!.limitations) await expect(main).toContainText(sentences[limitation] ?? limitation);
  const summary = await raw.summary(first.attemptId);
  const total = page.locator(`[data-value="${String(summary.e_total.value)}"]`).first();
  await expect(total).toHaveAttribute("data-unit", "hartree");
  expect(await shown(total)).toBe(summary.e_total.value);
  await expect(page.locator("td[data-unit=bohr]").first()).toBeVisible();
  await noText(page, FORBIDDEN);

  // Comparisons take runs of one project.
  const again = await submitScf(first.structureId, first.projectId, { maxIterations: "99" });
  const larger = await submitScf(first.structureId, first.projectId, { basis: "6-31g" });
  const unfinished = await submitScf(first.structureId, first.projectId, { maxIterations: "1" });
  for (const id of [again, larger, unfinished]) await settle(id, 600_000);
  const compare = async (ids: string[], allow: boolean) => {
    await page.goto(`/quantum/compare?runs=${encodeURIComponent(JSON.stringify(ids))}`);
    if (allow) await page.getByLabel("Allow model differences").check();
    await page.getByRole("button", { name: "Compare" }).click();
  };

  await compare([first.attemptId, again], false);
  for (const id of [first.attemptId, again]) {
    const value = page.locator(`tr[data-run="${id}"] [data-value]`);
    expect(await shown(value)).toBe((await raw.summary(id)).e_total.value);
  }
  await expect(page.getByRole("heading", { name: "Different models: not a numerical error" })).toHaveCount(0);
  await noText(page, FORBIDDEN);

  await compare([first.attemptId, larger], false);
  await expect(page.getByRole("heading", { name: "These runs cannot be compared" })).toBeVisible();
  await expect(page.locator("tr[data-run]")).toHaveCount(0);
  await compare([first.attemptId, larger], true);
  await expect(page.getByRole("heading", { name: "Different models: not a numerical error" })).toBeVisible();
  await expect(page.getByRole("rowheader", { name: /^\/basis/ }).first()).toBeVisible();

  await compare([first.attemptId, unfinished], true);
  await expect(page.getByRole("heading", { name: "These runs cannot be compared" })).toBeVisible();
  await expect(page.locator("tr[data-run]")).toHaveCount(0);
});
