import { readFileSync } from "node:fs";
import { expect, test } from "@playwright/test";
import { settle } from "../../integration/helpers/api.ts";
import { openRun, waitForState, openDetails } from "../../integration/helpers/page.ts";
import { example, raw, seedMolecule, submitScf } from "./support/helpers.ts";

const reference = JSON.parse(
  readFileSync(new URL("../../../fixtures/reference/quantum/pyscf/h2-sto3g.json", import.meta.url), "utf8"),
) as { e_total: number };

const H2_14 = "2\nH2 at 1.4 bohr\nH 0.0 0.0 0.0\nH 0.0 0.0 1.4\n";

test("T-Q-D03 T-Q-S05 scf trace equals the stored trace", async ({ page }) => {
  const { projectId, structureId } = await seedMolecule(H2_14, "bohr");
  const attemptId = await submitScf(structureId, projectId);
  expect((await settle(attemptId, 120_000)).state).toBe("succeeded");
  await openRun(page, "quantum", attemptId);
  await page.getByRole("tab", { name: "SCF" }).click();
  const rows = page.getByRole("group", { name: "SCF trace" }).locator("tbody tr:not([aria-hidden])");
  const stored = await raw.rows(attemptId, "scf_trace.bsar");
  await expect(rows).toHaveCount(stored.length / 6);
  for (let i = 0; i < stored.length / 6; i++) {
    const titles = await rows.nth(i).locator("td").evaluateAll((cells) => cells.map((c) => c.getAttribute("title")));
    const expected = Array.from(stored.slice(i * 6, i * 6 + 6), (v) => (Number.isNaN(v) ? "not available" : String(v)));
    expect(titles).toEqual(expected);
  }
  await expect(rows.first().locator("td").nth(2)).toHaveText("—");
  expect(await page.getByRole("main").innerText()).not.toContain("%");
  expect(Math.abs((await raw.summary(attemptId)).e_total.value - reference.e_total)).toBeLessThanOrEqual(1e-7);
});

test("T-Q-D03 T-Q-S05 scf monitor reports iterations of a run that is then cancelled", async ({ page }) => {
  const { projectId, structureId } = await seedMolecule(example("h32_lines_bohr.xyz"), "bohr");
  const attemptId = await submitScf(structureId, projectId, { basis: "6-31g", provider: "direct", maxIterations: "73" });
  await openRun(page, "quantum", attemptId);
  await openDetails(page);
  await page.getByRole("tab", { name: "SCF" }).click();
  const monitor = page.getByRole("region", { name: "SCF monitor" });
  await expect(monitor).toContainText("of at most 73", { timeout: 120_000 });
  await expect(monitor.locator("tbody tr").first()).toBeVisible({ timeout: 300_000 });
  expect(await page.getByRole("main").innerText()).not.toContain("%");
  await page.getByRole("tab", { name: "Summary" }).click();
  await page.getByRole("button", { name: "Cancel", exact: true }).click();
  await waitForState(page, "cancelled", 120_000);
  await page.getByRole("tab", { name: "Energy" }).click();
  await expect(page.getByRole("heading", { level: 2, name: "Energy" })).toBeVisible();
  await expect(page.getByTestId("e_total")).toHaveCount(0);
});
