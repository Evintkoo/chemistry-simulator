import { afterEach, expect, it } from "vitest";
import { page } from "vitest/browser";
import { createMemoryHistory, createRootRoute, createRouter, RouterProvider } from "@tanstack/react-router";
import { createApi, createClientLog } from "@bstudio/web-client";
import { projectDetail, projectDraft } from "../../../../../../tests/web/fixtures.ts";
import { cleanupApp, renderApp } from "../../../app/testdata/app.tsx";
import { composeFeatures } from "../feature.ts";
import designer from "./designer.tsx";

afterEach(cleanupApp);

const { module, missing } = composeFeatures({ "./features/designer.tsx": { default: designer } });

it("registers the designer page", async () => {
  expect(missing).not.toContain("experiment");
  const Page = module.pages.experiment;
  const router = createRouter({ routeTree: createRootRoute({ component: () => <Page projectId="p" /> }), history: createMemoryHistory() });
  await renderApp(<RouterProvider router={router} />, {
    "GET /api/v1/projects/p": [{ status: 200, json: { ...projectDetail, structures: [] } }],
    "GET /api/v1/projects/p/draft": [{ status: 200, json: { ...projectDraft, recipe: null } }],
  });
  await expect.element(page.getByText("Create a structure first")).toBeVisible();
});

it("registers the starter", async () => {
  expect(module.starters.map((s) => s.id)).toEqual(["lj-256"]);
  const api = createApi({
    baseUrl: "http://127.0.0.1:1", fetchImpl: (i, o) => fetch(i, o), log: createClientLog({ level: "info", now: () => 0 }),
    onServerVersion: () => {}, sleep: async () => {},
  });
  const got = await module.starters[0]!.start(api);
  expect(got.ok ? "ok" : got.error.code).toBe("network");
});
