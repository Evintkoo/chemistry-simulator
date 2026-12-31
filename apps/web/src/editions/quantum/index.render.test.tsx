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

// A page the router shows alone owns the h1; a view inside a run or compare template starts at h2.
const cases: [string, ReactNode, 1 | 2][] = [
  ["Molecule", <Structure projectId="p" />, 1],
  ["New calculation", <Experiment projectId="p" />, 1],
  ["Bond scan study", <Study studyId="s" />, 1],
  ["Reference results", <Reference />, 1],
  ["SCF", view("scf", "scf"), 2],
  ["Energy", view("scf", "energy"), 2],
  ["Fields", view("field", "fields"), 2],
  ["Bond scan", view("scf", "scan"), 2],
  ["Comparison", quantum.compareContent(comparison, ["A", "B"]), 2],
];

it.each(cases)("renders %s", async (heading, element, level) => {
  const root = createRootRoute({ component: () => <>{element}</> });
  const router = createRouter({ routeTree: root, history: createMemoryHistory() });
  await renderApp(<RouterProvider router={router} />);
  await expect.element(page.getByRole("heading", { level, name: heading, exact: true })).toBeVisible();
});
