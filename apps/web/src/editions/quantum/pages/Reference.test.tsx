import { createMemoryHistory, createRootRoute, createRouter, RouterProvider } from "@tanstack/react-router";
import { afterEach, expect, it } from "vitest";
import { page } from "vitest/browser";
import { projectDetail, projectDraft, structureRevision } from "../../../../../../tests/web/fixtures.ts";
import { cleanupApp, renderApp } from "../../../app/testdata/app.tsx";
import { renderPage } from "../testdata/renderPage.tsx";
import Reference from "./Reference.tsx";

afterEach(cleanupApp);

it("shows its heading", async () => {
  const root = createRootRoute({ component: () => <Reference /> });
  await renderApp(<RouterProvider router={createRouter({ routeTree: root, history: createMemoryHistory() })} />);
  await expect.element(page.getByRole("heading", { level: 1, name: "Reference results" })).toBeVisible();
});

it("starts the tutorial: a hydrogen simulation, ready in the designer", async () => {
  const app = await renderPage(<Reference />, {
    "POST /api/v1/projects": [{ status: 201, json: projectDetail }],
    [`POST /api/v1/projects/${projectDetail.id}/structures`]: [{ status: 201, json: structureRevision }],
    [`PUT /api/v1/projects/${projectDetail.id}/draft`]: [{ status: 200, json: projectDraft }],
  });
  await page.getByRole("button", { name: "Start tutorial" }).click();
  await expect.poll(() => app.at().pathname).toBe(`/quantum/projects/${projectDetail.id}/experiments/new`);
});
