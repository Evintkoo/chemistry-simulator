// W06-11: the policy and cache headers of the real server, and no violation on any route.
import { expect, test } from "@playwright/test";
import { seedExamples } from "../helpers/examples.ts";
import { openRun, openView, watchPage } from "../helpers/page.ts";

const POLICY = "default-src 'self'; script-src 'self'; style-src 'self'; worker-src 'self'; img-src 'self'; font-src 'self'; " +
  "connect-src 'self'; object-src 'none'; base-uri 'none'; form-action 'self'; frame-ancestors 'none'";

test("W06-11 policy and headers from the real server", async ({ page }) => {
  const { materials, quantum } = await seedExamples();
  for (const path of ["/", `/materials/runs/${materials.md}`]) {
    const reply = await page.request.get(path);
    expect(reply.headers()["content-security-policy"], path).toBe(POLICY);
    expect(reply.headers()["cache-control"], path).toBe("no-cache");
  }
  const asset = /(\/assets\/[^"]+\.js)/.exec(await (await page.request.get("/")).text())![1];
  const served = await page.request.get(asset);
  expect(served.headers()["content-security-policy"]).toBe(POLICY);
  expect(served.headers()["cache-control"]).toContain("immutable");

  const watch = watchPage(page);
  for (const path of ["/", "/simulations", "/simulations?view=runs", "/settings", "/docs", "/about", `/materials/projects/${materials.projectId}?view=history`, "/compare", "/materials/compare"]) {
    await page.goto(path);
    await expect(page.getByRole("heading", { level: 1 })).toBeVisible();
    await page.waitForLoadState("networkidle");
  }
  // The run pages bring the chart and, with an edition registered, the viewport and field worker.
  for (const [edition, attempt] of [["materials", materials.md], ["quantum", quantum.densityField]] as const) {
    await openRun(page, edition, attempt);
    for (const view of ["Summary", "Data", "Record"]) await openView(page, view);
  }
  watch.assertClean();
});
