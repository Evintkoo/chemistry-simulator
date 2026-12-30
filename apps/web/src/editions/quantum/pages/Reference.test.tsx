import { createMemoryHistory, createRootRoute, createRouter, RouterProvider } from "@tanstack/react-router";
import { afterEach, expect, it } from "vitest";
import { page } from "vitest/browser";
import { cleanupApp, renderApp } from "../../../app/testdata/app.tsx";
import Reference from "./Reference.tsx";

afterEach(cleanupApp);

it("shows its heading", async () => {
  const root = createRootRoute({ component: () => <Reference /> });
  await renderApp(<RouterProvider router={createRouter({ routeTree: root, history: createMemoryHistory() })} />);
  await expect.element(page.getByRole("heading", { level: 1, name: "Reference results" })).toBeVisible();
});
