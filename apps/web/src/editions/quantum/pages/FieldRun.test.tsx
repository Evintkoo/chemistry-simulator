import { createMemoryHistory, createRootRoute, createRouter, RouterProvider } from "@tanstack/react-router";
import { afterEach, expect, it } from "vitest";
import { page, userEvent } from "vitest/browser";
import { attemptSucceeded } from "../../../../../../tests/web/fixtures.ts";
import { cleanupApp, renderApp, sent } from "../../../app/testdata/app.tsx";
import { field, routes, run as scf } from "../testdata/fieldRoutes.ts";
import { renderPage } from "../testdata/renderPage.tsx";
import FieldRun from "./FieldRun.tsx";

afterEach(cleanupApp);

it("shows its heading and then the error of a field run the server does not have", async () => {
  const run = { ...attemptSucceeded, edition: "quantum" as const, action: "field" };
  const root = createRootRoute({ component: () => <FieldRun run={run} /> });
  await renderApp(<RouterProvider router={createRouter({ routeTree: root, history: createMemoryHistory() })} />);
  await expect.element(page.getByRole("heading", { level: 2, name: "Fields" })).toBeVisible();
  await expect.element(page.getByRole("alert")).toBeVisible();
});

it("computes a field of a converged run, changes only the view of it, and saves its figures", async () => {
  const saved: string[] = [];
  const keep = (e: MouseEvent) => {
    const link = e.target as HTMLAnchorElement;
    if (link.download) { saved.push(link.download); e.preventDefault(); }
  };
  document.addEventListener("click", keep, true);
  const app = await renderPage(<FieldRun run={scf} />, { ...routes, "GET /api/v1/attempts/field-1": [{ status: 200, json: field }] });
  await page.getByText("Advanced: choose the field and its grid").click();
  await page.getByRole("button", { name: "Compute field" }).click({ timeout: 30_000 });
  await expect.element(page.getByRole("img", { name: "Field slice" }), { timeout: 30_000 }).toBeVisible();
  await expect.poll(() => app.at().search).toMatchObject({ field: "field-1" });
  await page.getByRole("textbox", { name: /^Isovalue/ }).fill("0.1");
  await expect.poll(() => app.at().search).toMatchObject({ iso: 0.1 });
  await userEvent.selectOptions(page.getByRole("combobox", { name: "Cut across the axis" }), "0");
  await expect.poll(() => app.at().search).toMatchObject({ axis: 0 });
  await page.getByRole("slider", { name: "Slice" }).fill("2");
  await expect.poll(() => app.at().search).toMatchObject({ slice: 2 });
  await page.getByRole("button", { name: "Download slice values (CSV)" }).click();
  expect(saved).toHaveLength(1);
  expect(saved[0]).toContain("slice-x3");
  expect(await sent(app, "POST", `/api/v1/projects/${scf.projectId}/jobs`)).toHaveLength(1);
  document.removeEventListener("click", keep, true);
}, 120_000);
