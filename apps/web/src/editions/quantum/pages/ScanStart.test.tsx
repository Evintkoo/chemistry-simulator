import { createMemoryHistory, createRootRoute, createRouter, RouterProvider } from "@tanstack/react-router";
import { afterEach, expect, it } from "vitest";
import { page } from "vitest/browser";
import { artifactListMd, attemptSucceeded, study } from "../../../../../../tests/web/fixtures.ts";
import { cleanupApp, renderApp, sent } from "../../../app/testdata/app.tsx";
import { renderPage } from "../testdata/renderPage.tsx";
import ScanStart from "./ScanStart.tsx";

afterEach(cleanupApp);

it("shows its heading and then the server error", async () => {
  const root = createRootRoute({ component: () => <ScanStart run={attemptSucceeded} live={{ series: [], warnings: [], connectivity: { status: "live", lastConfirmedAt: null } }} /> });
  await renderApp(<RouterProvider router={createRouter({ routeTree: root, history: createMemoryHistory() })} />);
  await expect.element(page.getByRole("heading", { level: 2, name: "Bond scan" })).toBeVisible();
  await expect.element(page.getByRole("alert").first()).toBeVisible();
});

it("starts the scan of a hydrogen run at the distances given and opens the study", async () => {
  const run = { ...attemptSucceeded, edition: "quantum" as const, action: "scf" };
  const app = await renderPage(<ScanStart run={run} live={{ series: [], warnings: [], connectivity: { status: "live", lastConfirmedAt: null } }} />, {
    [`GET /api/v1/attempts/${run.id}/artifacts`]: [{ status: 200, json: { ...artifactListMd, config: { structure: { atoms: [{ z: 1 }, { z: 1 }] } } } }],
    "POST /api/v1/studies": [{ status: 201, json: study }],
  });
  await page.getByRole("button", { name: "Start bond scan" }).click();
  await expect.poll(() => app.at().pathname).toBe(`/quantum/studies/${study.id}`);
  const [post] = (await sent(app, "POST", "/api/v1/studies")) as unknown as { body: { distancesBohr: number[] } }[];
  expect(post!.body.distancesBohr).toHaveLength(5);
});
