import { createMemoryHistory, createRootRoute, createRouter, RouterProvider } from "@tanstack/react-router";
import { afterEach, expect, it } from "vitest";
import { page } from "vitest/browser";
import { attemptSucceeded } from "../../../../../../tests/web/fixtures.ts";
import { cleanupApp, renderApp } from "../../../app/testdata/app.tsx";
import ScanStart from "./ScanStart.tsx";

afterEach(cleanupApp);

it("shows its heading and then the server error", async () => {
  const root = createRootRoute({ component: () => <ScanStart run={attemptSucceeded} live={{ series: [], warnings: [], connectivity: { status: "live", lastConfirmedAt: null } }} /> });
  await renderApp(<RouterProvider router={createRouter({ routeTree: root, history: createMemoryHistory() })} />);
  await expect.element(page.getByRole("heading", { level: 2, name: "Bond scan" })).toBeVisible();
  await expect.element(page.getByRole("alert").first()).toBeVisible();
});
