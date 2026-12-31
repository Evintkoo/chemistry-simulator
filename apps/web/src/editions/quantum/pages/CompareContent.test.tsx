import { createMemoryHistory, createRootRoute, createRouter, RouterProvider } from "@tanstack/react-router";
import { afterEach, expect, it } from "vitest";
import { page } from "vitest/browser";
import { comparison } from "../../../../../../tests/web/fixtures.ts";
import { cleanupApp, renderApp } from "../../../app/testdata/app.tsx";
import CompareContent from "./CompareContent.tsx";

afterEach(cleanupApp);

it("shows its heading and then the server error", async () => {
  const root = createRootRoute({ component: () => <CompareContent comparison={comparison} names={["A", "B"]} /> });
  await renderApp(<RouterProvider router={createRouter({ routeTree: root, history: createMemoryHistory() })} />);
  await expect.element(page.getByRole("heading", { level: 2, name: "Comparison" })).toBeVisible();
  await expect.element(page.getByRole("alert").first()).toBeVisible();
});
