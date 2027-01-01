import { afterEach, expect, it } from "vitest";
import { page } from "vitest/browser";
import { createMemoryHistory, RouterProvider } from "@tanstack/react-router";
import { jobList, projectDetail } from "../../../../../tests/web/fixtures.ts";
import { createAppRouter } from "../../app/router.tsx";
import { cleanupApp, renderApp } from "../../app/testdata/app.tsx";
import { moduleWith } from "../../app/testModules.ts";

afterEach(cleanupApp);

const pid = projectDetail.id;
const base = `/materials/projects/${pid}`;
const job = jobList.items[0]!;
const run = (n: number, createdAt: string) => ({ ...job, attempt: { ...job.attempt, id: `0190f000-0000-7000-8000-0000000000e${n}`, projectId: pid, edition: "materials" as const, createdAt } });

async function open(path: string, items: typeof jobList.items) {
  const module = moduleWith();
  module.pages.experiment = () => <p>Set up page</p>;
  const router = createAppRouter(new Map([["materials", module]]), createMemoryHistory({ initialEntries: [path] }));
  await renderApp(<RouterProvider router={router} />, {
    "GET /api/v1/jobs": [{ status: 200, json: { items, nextCursor: null } }],
    [`GET /api/v1/projects/${pid}`]: [{ status: 200, json: projectDetail }],
  });
  return router;
}

it("a simulation's address opens its newest run", async () => {
  // The older job was rerun, so it is the newest run although it is listed second.
  const router = await open(base, [run(1, "2026-12-30T10:00:00Z"), run(2, "2026-12-31T10:00:00Z")]);
  await expect.poll(() => router.state.location.pathname).toBe("/materials/runs/0190f000-0000-7000-8000-0000000000e2");
});

it("a simulation that never ran opens on its setup", async () => {
  const router = await open(base, []);
  await expect.element(page.getByText("Set up page")).toBeVisible();
  expect(router.state.location.pathname).toBe(`${base}/experiments/new`);
});

it("History keeps the atoms, setups, studies and each run's record reachable", async () => {
  const router = await open(`${base}?view=history`, [run(1, "2026-12-30T10:00:00Z")]);
  for (const name of ["Atoms", "Setups", "Studies", "Records"]) await expect.element(page.getByRole("heading", { name, exact: true })).toBeVisible();
  await expect.element(page.getByRole("link", { name: /^Record of the run/ })).toHaveAttribute("href", "/materials/runs/0190f000-0000-7000-8000-0000000000e1?view=provenance");
  expect(router.state.location.pathname).toBe(base);
});

it("reads every page of runs before choosing the newest", async () => {
  const module = moduleWith();
  const router = createAppRouter(new Map([["materials", module]]), createMemoryHistory({ initialEntries: [base] }));
  await renderApp(<RouterProvider router={router} />, {
    "GET /api/v1/jobs?cursor=": [{ status: 200, json: { items: [run(3, "2026-12-31T10:00:00Z"), run(4, "2026-12-30T10:00:00Z")], nextCursor: "c2" } }],
    "GET /api/v1/jobs?cursor=c2": [{ status: 200, json: { items: [run(5, "2026-12-29T10:00:00Z")], nextCursor: null } }],
  });
  await expect.poll(() => router.state.location.pathname).toBe("/materials/runs/0190f000-0000-7000-8000-0000000000e3");
});

it("says why a simulation whose runs cannot be read does not open", async () => {
  const module = moduleWith();
  const router = createAppRouter(new Map([["materials", module]]), createMemoryHistory({ initialEntries: [base] }));
  await renderApp(<RouterProvider router={router} />, {
    "GET /api/v1/jobs": [{ status: 422, json: { type: "about:blank", title: "t", status: 422, code: "unsupported", detail: "d", traceId: "tr", recoverable: false, issues: [] } }],
  });
  await expect.element(page.getByRole("heading", { level: 1, name: "Simulation" })).toBeVisible();
});
