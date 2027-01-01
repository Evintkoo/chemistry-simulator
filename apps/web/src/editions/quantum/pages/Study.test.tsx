import { createMemoryHistory, createRootRoute, createRouter, RouterProvider } from "@tanstack/react-router";
import { afterEach, expect, it } from "vitest";
import { page } from "vitest/browser";
import { artifactListMd, attemptSucceeded, jobResponse, study } from "../../../../../../tests/web/fixtures.ts";
import { cleanupApp, renderApp, sent } from "../../../app/testdata/app.tsx";
import Study from "./Study.tsx";

afterEach(cleanupApp);

it("shows its heading and then the server error", async () => {
  const root = createRootRoute({ component: () => <Study studyId="s" /> });
  await renderApp(<RouterProvider router={createRouter({ routeTree: root, history: createMemoryHistory() })} />);
  await expect.element(page.getByRole("heading", { level: 1, name: "Bond scan study" })).toBeVisible();
  await expect.element(page.getByRole("alert").first()).toBeVisible();
});

it("retries a point that is left out, and saves the curve as shown", async () => {
  const saved: string[] = [];
  const keep = (e: MouseEvent) => {
    const link = e.target as HTMLAnchorElement;
    if (link.download) { saved.push(link.download); e.preventDefault(); }
  };
  document.addEventListener("click", keep, true);
  const id = "0190a000-0000-7000-8000-00000000000a";
  const attempt = { ...attemptSucceeded, id, edition: "quantum" as const, action: "scf", state: "failed" as const, validity: null };
  const scan = { ...study, kind: "bond_scan", points: [{ index: 0, label: { distanceBohr: 1.4 }, jobId: attempt.jobId, attempt }] };
  const root = createRootRoute({ component: () => <Study studyId={study.id} /> });
  const app = await renderApp(<RouterProvider router={createRouter({ routeTree: root, history: createMemoryHistory() })} />, {
    [`GET /api/v1/studies/${study.id}`]: [{ status: 200, json: scan }],
    [`GET /api/v1/attempts/${id}/artifacts`]: [{ status: 200, json: artifactListMd }],
    [`POST /api/v1/attempts/${id}/retry`]: [{ status: 202, json: jobResponse }],
  });
  await page.getByRole("button", { name: "Retry", exact: true }).click();
  await expect.poll(async () => (await sent(app, "POST", `/api/v1/attempts/${id}/retry`)).length).toBe(1);
  await page.getByRole("button", { name: "Download CSV" }).click();
  expect(saved).toHaveLength(1);
  expect(saved[0]).toContain("bond-scan");
  document.removeEventListener("click", keep, true);
});
