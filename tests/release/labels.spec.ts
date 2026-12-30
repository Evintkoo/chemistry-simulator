// FR-2: a number that does not come from an accepted run never looks accepted.
import { execFileSync } from "node:child_process";
import { mkdtempSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { expect, test, type Page } from "@playwright/test";
import { api, settle, unwrap } from "../integration/helpers/api.ts";
import { mdParameters, scfParameters, seedExamples, type Examples } from "../integration/helpers/examples.ts";
import { BASE } from "./compose.ts";

/** The numbers of the main content with no word of doubt on a panel around them, and any "Accepted". */
async function unlabelled(page: Page): Promise<string[]> {
  return page.getByRole("main").evaluate((main) => {
    const doubt = /Partial|Invalid|Not converged/;
    const bad: string[] = [];
    for (const element of main.querySelectorAll("td, .ui-metric-value, [data-value]")) {
      const text = element.textContent ?? "";
      if (!/\d/.test(text) || (element as HTMLElement).offsetParent === null) continue;
      let node: Element | null = element;
      while (node !== null && node !== main && !doubt.test(node.textContent ?? "")) node = node.parentElement;
      if (node === null || !doubt.test(node.textContent ?? "")) bad.push(text);
    }
    if (/\bAccepted\b/.test(main.textContent ?? "")) bad.push("the word Accepted");
    return bad;
  });
}

async function everyView(page: Page, path: string): Promise<void> {
  await page.goto(`${BASE}${path}`);
  await expect(page.getByRole("heading", { level: 1 })).toBeVisible();
  await expect(page.locator(".ui-badge").first()).toBeVisible();
  const tabs = await page.getByRole("tab").allTextContents();
  for (const name of tabs) {
    // Sizes, digests and warnings are not results.
    if (name === "Provenance" || name === "Diagnostics") continue;
    await page.getByRole("tab", { name, exact: true }).click();
    await expect(page.getByRole("main").locator(".ui-spinner")).toHaveCount(0, { timeout: 30_000 });
    expect(await unlabelled(page), `${path} view ${name}`).toEqual([]);
  }
}

async function report(attemptId: string): Promise<string> {
  const client = api();
  const created = await unwrap(client.createExport({ attemptIds: [attemptId] }, { idempotencyKey: `labels-${attemptId}` }));
  await expect.poll(async () => (await unwrap(client.getExport(created.id))).state, { timeout: 120_000 }).toBe("succeeded");
  const zip = join(mkdtempSync(join(tmpdir(), "labels-")), "export.zip");
  writeFileSync(zip, Buffer.from(await (await fetch(client.exportDownloadUrl(created.id))).arrayBuffer()));
  return execFileSync("python3", ["-I", "-c",
    "import sys,zipfile\nz=zipfile.ZipFile(sys.argv[1])\n" +
    "print(z.read(next(n for n in z.namelist() if n.endswith('report.md'))).decode())", zip], { encoding: "utf8" });
}

let examples: Examples;
test.beforeAll(async () => {
  examples = await seedExamples();
});

test("T-FR-2 only accepted values look accepted", async ({ page }) => {
  const client = api();
  const { nonconverged, h2o, projectId: quantum } = examples.quantum;
  const { cancelledMd, md, projectId: materials } = examples.materials;

  // The instrument sees a bare number and a false label.
  await page.setContent("<main><table><tr><td>1.5</td></tr></table><p>Accepted</p></main>");
  expect(await unlabelled(page)).toEqual(["1.5", "the word Accepted"]);

  await everyView(page, `/quantum/runs/${nonconverged}`);
  await everyView(page, `/materials/runs/${cancelledMd}`);
  for (const id of [nonconverged, cancelledMd]) expect(await report(id)).toMatch(/^PARTIAL /);

  // Comparing with an accepted run: refused, or the doubtful series is labelled.
  for (const [edition, doubtful, accepted] of [["quantum", nonconverged, h2o], ["materials", cancelledMd, md]] as const) {
    const compared = await client.createComparison({ attemptIds: [doubtful, accepted], allowModelDifference: true });
    if (!compared.ok) {
      expect(compared.error.status).toBe(422);
      continue;
    }
    await page.goto(`${BASE}/${edition}/compare?runs=${doubtful},${accepted}`);
    await page.getByRole("button", { name: /^Compare/ }).click();
    const series = page.getByRole("region", { name: `Run ${doubtful}` });
    await expect(series).toBeVisible();
    for (const metric of await series.locator(".ui-metric").all()) {
      await expect(metric).toContainText(/Partial|Invalid|Not converged/);
    }
  }

  // Studies of doubtful runs only: a scan that may not converge and a sweep that is cancelled.
  const hydrogen = (await unwrap(client.getAttempt(examples.quantum.h2))).recipeId;
  const structureId = (await unwrap(client.getProject(quantum))).recipes.find((r) => r.id === hydrogen)!.structureId;
  const capped = await unwrap(client.createRecipe(quantum, { structureId, action: "scf", seed: 2, inputs: [], parameters: scfParameters(1) }));
  const scan = await unwrap(client.createStudy({ projectId: quantum, recipeId: capped.id, kind: "bond_scan", distancesBohr: [1.4] },
    { idempotencyKey: `labels-scan-${Date.now()}` }));
  for (const point of scan.points) {
    expect((await settle(point.attempt.id, 120_000)).state).toBe("nonconverged");
  }
  await everyView(page, `/quantum/studies/${scan.id}`);

  const lattice = (await unwrap(client.getProject(materials))).structures[0]!.id;
  const long = await unwrap(client.createRecipe(materials, {
    structureId: lattice, action: "md", seed: 3, inputs: [], parameters: mdParameters(2_000_000),
  }));
  const sweep = await unwrap(client.createStudy({
    projectId: materials, recipeId: long.id, kind: "sweep", temperatures: [1], densities: [0.8442], seeds: [3],
  }, { idempotencyKey: `labels-sweep-${Date.now()}` }));
  const point = sweep.points[0]!.attempt.id;
  await expect.poll(async () => (await unwrap(client.getAttempt(point))).progress, { timeout: 120_000 }).not.toBeNull();
  await unwrap(client.cancelAttempt(point));
  await settle(point, 120_000);
  await everyView(page, `/materials/studies/${sweep.id}`);
});
