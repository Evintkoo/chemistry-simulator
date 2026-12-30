import { afterEach, expect, it } from "vitest";
import { page } from "vitest/browser";
import { createMemoryHistory, RouterProvider } from "@tanstack/react-router";
import type { EditionModule } from "./editionRegistry.ts";
import { createAppRouter } from "./router.tsx";
import { cleanupApp, renderApp } from "./testdata/app.tsx";
import { moduleWith } from "./testModules.ts";

afterEach(cleanupApp);

const at = (path: string, modules: ReadonlyMap<"materials" | "quantum", EditionModule> = new Map()) =>
  renderApp(<RouterProvider router={createAppRouter(modules, createMemoryHistory({ initialEntries: [path] }))} />);

it.each(["/physics/runs/y", "/quantum/reference", "/no/such/page"])("%s is not found", async (path) => {
  await at(path);
  await expect.element(page.getByText("Page not found")).toBeVisible();
});

it("renders a module page when the module is there", async () => {
  const module = moduleWith();
  module.pages.reference = () => <p>Probe reference</p>;
  await at("/materials/reference", new Map([["materials", module]]));
  await expect.element(page.getByText("Probe reference")).toBeVisible();
});
