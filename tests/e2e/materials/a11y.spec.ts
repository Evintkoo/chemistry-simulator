// Every materials route and run view: both themes, four widths and 200% zoom, and no CSP or console error.
import { randomUUID } from "node:crypto";
import { expect, test } from "@playwright/test";
import { api, unwrap } from "../../integration/helpers/api.ts";
import { seedExamples } from "../../integration/helpers/examples.ts";
import { expectAccessible, watchPage } from "../../integration/helpers/page.ts";
import { baseUrl } from "../../integration/helpers/stack.ts";

const SIZES = [
  { width: 360, height: 800, deviceScaleFactor: 1 },
  { width: 768, height: 900, deviceScaleFactor: 1 },
  { width: 1024, height: 900, deviceScaleFactor: 1 },
  { width: 1440, height: 900, deviceScaleFactor: 1 },
  { width: 720, height: 450, deviceScaleFactor: 2 },
];

let routes: string[] = [];
let results = "";

test.beforeAll(async () => {
  const { materials } = await seedExamples();
  const project = materials.projectId;
  const study = async (attemptId: string, request: { kind: "sweep"; temperatures: number[]; densities: number[]; seeds: number[] } | { kind: "vacancy"; atomId: number }) => {
    const { recipeId } = await unwrap(api().getAttempt(attemptId));
    return (await unwrap(api().createStudy({ projectId: project, recipeId, ...request }, { idempotencyKey: randomUUID() }))).id;
  };
  const sweep = await study(materials.md, { kind: "sweep", temperatures: [1.2], densities: [0.8], seeds: [1] });
  const vacancy = await study(materials.relax, { kind: "vacancy", atomId: 1 });
  const run = (id: string, view: string) => `/materials/runs/${id}?view=${view}`;
  results = run(materials.md, "results");
  routes = [
    `/materials/projects/${project}/structure`, `/materials/projects/${project}/experiments/new`,
    `/materials/studies/${sweep}`, `/materials/studies/${vacancy}`, "/materials/reference", "/materials/compare",
    run(materials.md, "status"), results, run(materials.md, "trajectory"), run(materials.mc, "results"), run(materials.mc, "trajectory"),
    run(materials.relax, "relaxation"), run(materials.rdf, "analysis"), run(materials.msd, "analysis"),
  ];
});

for (const theme of ["light", "dark"] as const) {
  for (const size of SIZES) {
    test(`materials ${theme} at ${size.width}x${size.height}@${size.deviceScaleFactor}`, async ({ browser }) => {
      const context = await browser.newContext({
        baseURL: baseUrl, colorScheme: theme,
        viewport: { width: size.width, height: size.height }, deviceScaleFactor: size.deviceScaleFactor,
      });
      const page = await context.newPage();
      const watch = watchPage(page);
      for (const route of routes) {
        await page.goto(route);
        await expect(page.getByRole("heading", { level: 1 }), route).toBeVisible();
        await page.waitForLoadState("networkidle");
        await expectAccessible(page);
      }
      await page.goto(results);
      const [png] = await Promise.all([
        page.waitForEvent("download"), page.getByRole("button", { name: "Download PNG" }).first().click(),
      ]);
      expect(png.suggestedFilename()).toMatch(/\.png$/);
      watch.assertClean();
      await context.close();
    });
  }
}
