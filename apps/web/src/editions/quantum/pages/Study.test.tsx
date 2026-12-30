import { createMemoryHistory, createRootRoute, createRouter, RouterProvider } from "@tanstack/react-router";
import { afterEach, expect, it } from "vitest";
import { page } from "vitest/browser";
import { cleanupApp, renderApp } from "../../../app/testdata/app.tsx";
import Study from "./Study.tsx";

afterEach(cleanupApp);

it("shows its heading and then the server error", async () => {
  const root = createRootRoute({ component: () => <Study studyId="s" /> });
  await renderApp(<RouterProvider router={createRouter({ routeTree: root, history: createMemoryHistory() })} />);
  await expect.element(page.getByRole("heading", { level: 1, name: "Bond scan study" })).toBeVisible();
  await expect.element(page.getByRole("alert").first()).toBeVisible();
});
