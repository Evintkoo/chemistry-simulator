// Every page and view element the module hands to the shell renders and keeps its heading.
import type { ReactNode } from "react";
import { createMemoryHistory, createRootRoute, createRouter, RouterProvider } from "@tanstack/react-router";
import { afterEach, expect, it } from "vitest";
import { page } from "vitest/browser";
import { attemptSucceeded, comparison } from "../../../../../tests/web/fixtures.ts";
import { cleanupApp, renderApp } from "../../app/testdata/app.tsx";
import type { LiveRun } from "../../app/editionRegistry.ts";
import quantum from "./index.ts";

afterEach(cleanupApp);

const live: LiveRun = { series: [], warnings: [], connectivity: { status: "live", lastConfirmedAt: null } };
const run = { ...attemptSucceeded, edition: "quantum" as const, action: "scf" };
const { structure: Structure, experiment: Experiment, study: Study, reference: Reference } = quantum.pages;
const view = (action: string, id: string) => quantum.views({ ...run, action }, live).find((v) => v.id === id)?.content;

const cases: [string, ReactNode][] = [
  ["Molecule", <Structure projectId="p" />],
  ["Method and basis", <Experiment projectId="p" />],
  ["Bond scan study", <Study studyId="s" />],
  ["Reference results", <Reference />],
  ["SCF", view("scf", "scf")],
  ["Energy", view("scf", "energy")],
  ["Fields", view("field", "fields")],
  ["Bond scan", view("scf", "scan")],
  ["Comparison", quantum.compareContent(comparison)],
];

it.each(cases)("renders %s", async (heading, element) => {
  const root = createRootRoute({ component: () => <>{element}</> });
  const router = createRouter({ routeTree: root, history: createMemoryHistory() });
  await renderApp(<RouterProvider router={router} />);
  await expect.element(page.getByRole("heading", { level: 1, name: heading, exact: true })).toBeVisible();
});
