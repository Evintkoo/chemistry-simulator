import { createMemoryHistory, createRootRoute, createRouter, RouterProvider } from "@tanstack/react-router";
import { afterEach, expect, it } from "vitest";
import { page } from "vitest/browser";
import { attemptSucceeded } from "../../../../../../tests/web/fixtures.ts";
import { cleanupApp, renderApp } from "../../../app/testdata/app.tsx";
import FieldRun from "./FieldRun.tsx";

afterEach(cleanupApp);

it("shows its heading and then the error of a field run the server does not have", async () => {
  const run = { ...attemptSucceeded, edition: "quantum" as const, action: "field" };
  const root = createRootRoute({ component: () => <FieldRun run={run} /> });
  await renderApp(<RouterProvider router={createRouter({ routeTree: root, history: createMemoryHistory() })} />);
  await expect.element(page.getByRole("heading", { level: 1, name: "Fields" })).toBeVisible();
  await expect.element(page.getByRole("alert")).toBeVisible();
});
