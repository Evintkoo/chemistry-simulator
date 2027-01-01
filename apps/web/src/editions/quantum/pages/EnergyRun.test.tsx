import { afterEach, expect, it } from "vitest";
import { page } from "vitest/browser";
import { artifactListMd, jobResponse } from "../../../../../../tests/web/fixtures.ts";
import { cleanupApp, sent } from "../../../app/testdata/app.tsx";
import { renderPage } from "../testdata/renderPage.tsx";
import { live, run } from "../testdata/scf.ts";
import EnergyRun from "./EnergyRun.tsx";

afterEach(cleanupApp);

it("keeps its heading and shows why the files cannot be read", async () => {
  await renderPage(<EnergyRun run={run} live={live} />);
  await expect.element(page.getByRole("heading", { level: 2, name: "Energy" })).toBeVisible();
  await expect.element(page.getByRole("alert").first()).toBeVisible();
});

it("runs the same recipe again and opens the new run", async () => {
  const app = await renderPage(<EnergyRun run={run} live={live} />, {
    [`GET /api/v1/attempts/${run.id}/artifacts`]: [{ status: 200, json: { ...artifactListMd, artifacts: [], manifest: null, config: {} } }],
    [`POST /api/v1/projects/${run.projectId}/jobs`]: [{ status: 202, json: jobResponse }],
  });
  await page.getByRole("button", { name: "Run again" }).click();
  await expect.poll(() => app.at().pathname).toBe(`/quantum/runs/${jobResponse.attempt.id}`);
  expect(await sent(app, "POST", `/api/v1/projects/${run.projectId}/jobs`)).toHaveLength(1);
});
