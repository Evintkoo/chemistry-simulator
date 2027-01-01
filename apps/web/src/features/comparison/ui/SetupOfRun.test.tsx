import { afterEach, expect, it } from "vitest";
import { page } from "vitest/browser";
import { artifactListMd } from "../../../../../../tests/web/fixtures.ts";
import { cleanupApp, renderApp } from "../../../app/testdata/app.tsx";
import { SetupOfRun } from "./SetupOfRun.tsx";

afterEach(cleanupApp);

const id = "0190f000-0000-7000-8000-0000000000d1";
const path = `/api/v1/attempts/${id}/artifacts`;
const config = { action: "md", initial_temperature: 1.4, structure: { atoms: { ids: [1, 2] } } };

it("reads a run's setup once the row is on screen", async () => {
  await renderApp(<SetupOfRun id={id} edition="materials" />, { [`GET ${path}`]: [{ status: 200, json: { ...artifactListMd, config } }] });
  await expect.element(page.getByText("Molecular dynamics · 2 atoms · starts at T 1.4")).toBeVisible();
});

it("does not read a row that was never on screen", async () => {
  const app = await renderApp(<div style={{ height: 50, overflow: "hidden" }}><div style={{ height: 2000 }} /><SetupOfRun id={id} edition="materials" /></div>,
    { [`GET ${path}`]: [{ status: 200, json: artifactListMd }] });
  await expect.element(page.getByText("Reading the setup…")).toBeInTheDocument();
  await new Promise((resolve) => setTimeout(resolve, 200));
  expect((await app.requests()).filter((r) => r.path === path)).toEqual([]);
});
