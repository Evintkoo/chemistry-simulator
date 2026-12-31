import { expect, test, type Page } from "@playwright/test";
import { api, settle, submit, unwrap } from "../../integration/helpers/api.ts";
import { baseUrl } from "../../integration/helpers/stack.ts";
import { limits } from "../../../apps/web/src/editions/materials/content.ts";
import { apiRun, MC, MODEL, NVE, RUN_MS, seed, summaryOf, type Seeded } from "./runs.ts";
import { raw } from "./world.ts";
import { summaryLabel } from "../../../apps/web/src/features/results/model/summary.ts";

const escaped = (text: string) => text.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");

const short = { ...NVE, sampler: { kind: "nve", dt: 0.002, steps: 3000 } };

// Two chosen runs are compared at once.
async function select(page: Page, a: string, b: string): Promise<void> {
  await page.goto(`${baseUrl}/materials/compare?runs=${encodeURIComponent(JSON.stringify([a, b]))}`);
  await expect(page.getByRole("list", { name: "Runs" }).getByRole("button", { name: /^Remove / })).toHaveCount(2);
}
const content = (page: Page) => page.getByRole("region", { name: "Materials comparison" });
const differences = (page: Page) => page.getByRole("table", { name: "What differs" });
const results = (page: Page) => page.getByRole("table", { name: "Results" });

async function cancelled(s: Seeded): Promise<string> {
  const parameters = { ...NVE, sampler: { kind: "nve", dt: 0.002, steps: 1_000_000 } };
  const { attempt } = await submit(s.pid, { structureId: s.structureId, action: "md", seed: 1, parameters, inputs: [] });
  await expect.poll(async () => (await unwrap(api().getAttempt(attempt.id))).progress?.step ?? 0, { timeout: RUN_MS }).toBeGreaterThan(2500);
  await unwrap(api().cancelAttempt(attempt.id));
  await settle(attempt.id, RUN_MS);
  return attempt.id;
}

test("T-M-S07 compare shows stored values and refuses what differs in the model", async ({ page }) => {
  const s = await seed();
  const md = await apiRun(s, "md", short);
  const mc = await apiRun(s, "mc", MC);

  await select(page, md, mc);
  await expect(differences(page).locator('th[title="/sampler/kind"]')).toBeVisible();
  await page.getByRole("button", { name: "All numbers" }).click();
  for (const [column, aid] of [md, mc].entries()) {
    const summary = await summaryOf(aid);
    for (const [name, { value }] of Object.entries(summary)) {
      // A standard error stands beside its mean.
      if (name.endsWith("_columns") || (name.endsWith("_stderr") && `${name.slice(0, -7)}_mean` in summary)) continue;
      const row = results(page).getByRole("row").filter({ has: page.getByRole("rowheader", { name: new RegExp(`^${escaped(summaryLabel(name))}( \\(|$)`) }) });
      await expect(row.getByRole("cell").nth(column), name).toHaveAttribute("data-value", String(value));
    }
    await expect(results(page).getByRole("rowheader", { name: /\((ε|σ|τ)/ }).first()).toBeVisible();
    await expect(content(page).getByText("Accepted").first()).toBeVisible();
    for (const sentence of [...limits, ...(await raw.manifest(aid)).limitations]) await expect(content(page)).toContainText(sentence);
  }

  const wider = await apiRun(s, "md", { ...short, model: { ...MODEL, sigma: 1.1 } });
  await select(page, md, wider);
  await expect(page.getByRole("alert")).toContainText("/model/sigma");
  await expect(content(page)).toHaveCount(0);
  await page.getByRole("button", { name: "Compare anyway" }).click();
  await expect(differences(page).locator('th[title="/model/sigma"]')).toBeVisible();

  const longer = await apiRun(s, "md", { ...short, model: { ...MODEL, cutoff: 3 } });
  await select(page, md, longer);
  await expect(page.getByRole("alert")).toContainText("/model/cutoff");

  await select(page, md, await cancelled(s));
  await expect(page.getByRole("alert")).toContainText("did not pass every check");
  await expect(content(page)).toHaveCount(0);
});

test("T-M-S07 the two RDF analyses survive a reload", async ({ page }) => {
  const s = await seed();
  const a = await apiRun(s, "md", short);
  const b = await apiRun(s, "md", { ...short, sampler: { kind: "nve", dt: 0.001, steps: 3000 } });
  await select(page, a, b);
  await page.getByRole("button", { name: "Compute RDF for all runs" }).click();
  await page.waitForURL(/rdf=/, { timeout: RUN_MS });
  const rdf = new URL(page.url()).searchParams.get("rdf");
  expect(rdf!.split(",")).toHaveLength(2);
  await expect(content(page).getByRole("figure", { name: "g(r)" })).toBeVisible();

  await page.reload();
  await expect(content(page).getByRole("figure", { name: "g(r)" })).toBeVisible();
  expect(new URL(page.url()).searchParams.get("rdf")).toBe(rdf);
});
