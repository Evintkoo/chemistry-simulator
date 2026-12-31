import { afterEach, expect, it } from "vitest";
import { page } from "vitest/browser";
import { createMemoryHistory, RouterProvider } from "@tanstack/react-router";
import type { EditionModule } from "./editionRegistry.ts";
import { artifactListMd, attemptSucceeded } from "../../../../tests/web/fixtures.ts";
import { StudyButton } from "../features/live/ui/StudyButton.tsx";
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

it("sends the former Jobs address to the runs of My simulations", async () => {
  const router = createAppRouter(new Map(), createMemoryHistory({ initialEntries: ["/jobs?state=failed"] }));
  await renderApp(<RouterProvider router={router} />, { "GET /api/v1/jobs": [{ status: 200, json: { items: [], nextCursor: null } }] });
  await expect.element(page.getByRole("heading", { level: 1, name: "My simulations" })).toBeVisible();
  expect(router.state.location.pathname).toBe("/simulations");
  expect(router.state.location.search).toEqual({ view: "runs", state: "failed" });
});

it("keeps Help, the reference checks and About one click apart", async () => {
  await at("/docs", new Map([["materials", moduleWith()]]));
  await page.getByRole("link", { name: "Reference checks" }).click();
  await expect.element(page.getByRole("link", { name: "Atoms in a box", exact: true })).toHaveAttribute("href", "/materials/reference");
  await page.getByRole("link", { name: "About" }).click();
  await expect.element(page.getByText("Health checks")).toBeVisible();
});

it.each(["temperature", "bond"])("opens the study sheet of a run when a question on Home asks for it (%s)", async (asked) => {
  const run = { ...attemptSucceeded, edition: "materials" as const };
  const module = moduleWith({ studySheet: (_, props) => <StudyButton asked={props.asked}>Study form</StudyButton> });
  const api = {
    [`GET /api/v1/attempts/${run.id}`]: [{ status: 200, json: run }],
    [`GET /api/v1/attempts/${run.id}/events`]: [{ status: 200, sse: [] }],
    [`GET /api/v1/attempts/${run.id}/artifacts`]: [{ status: 200, json: { ...artifactListMd, manifest: null, artifacts: [] } }],
  };
  const router = createAppRouter(new Map([["materials", module]]),
    createMemoryHistory({ initialEntries: [`/materials/runs/${run.id}?study=${asked}`] }));
  await renderApp(<RouterProvider router={router} />, api);
  await expect.element(page.getByRole("dialog", { name: "Study" })).toBeVisible();
});
