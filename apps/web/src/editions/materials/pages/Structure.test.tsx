import { afterEach, expect, it } from "vitest";
import { page, userEvent } from "vitest/browser";
import { createApi, createClientLog } from "@bstudio/web-client";
import { projectDetail, projectDraft, structureRevision } from "../../../../../../tests/web/fixtures.ts";
import type { Routes } from "../../../../../../tests/web/testServer.ts";
import { cleanupApp, renderApp, sent } from "../../../app/testdata/app.tsx";
import { lattice } from "../ui/testdata/lattice.ts";
import { importOptions, Structure, structureActions } from "./Structure.tsx";

afterEach(cleanupApp);

const dead = createApi({
  baseUrl: "http://127.0.0.1:1", fetchImpl: (i, o) => fetch(i, o), log: createClientLog({ level: "info", now: () => 0 }),
  onServerVersion: () => {}, sleep: async () => {},
});

it("sends a cell only when all three edges are given", () => {
  expect(importOptions("a.xyz", ["", "", ""])).toEqual({ options: { format: "xyz", units: "lj_reduced" } });
  expect(importOptions("a.EXTXYZ", ["5", "6", "7"])).toEqual({ options: { format: "extxyz", units: "lj_reduced", cell: [5, 6, 7] } });
  expect(importOptions("a.xyz", ["5", "", "7"])).toHaveProperty("error");
});

it("reports a dead server from every action", async () => {
  const actions = structureActions(dead);
  const options = { format: "xyz" as const, units: "lj_reduced" as const };
  for (const reply of [
    await actions.preview("p", new Blob(["x"]), options),
    await actions.commit("p", lattice(), null),
    await actions.commitImport("p", "i", options, null),
  ]) {
    expect(reply.ok ? "ok" : reply.error.code).toBe("network");
  }
});

it("shows the error state and no structure when the project cannot be read", async () => {
  const problem = { type: "about:blank", title: "t", status: 503, code: "unavailable", detail: "d", traceId: "tr", recoverable: true, issues: [] };
  await renderApp(<Structure projectId="p" />, { "GET /api/v1/projects/p": [{ status: 503, json: problem }] });
  await expect.element(page.getByRole("alert")).toBeVisible();
  expect(document.querySelector("[data-testid=atom-count]")).toBeNull();
});

const P = projectDetail.id;
const DRAFT = `/api/v1/projects/${P}/draft`;
const COMMIT = `/api/v1/projects/${P}/structures`;
const clean = { ...projectDraft, structure: null, recipe: null };
const problem = (status: number, code: string) => ({ status, json: {
  type: "about:blank", title: "t", status, code, detail: "d", traceId: "tr", recoverable: true, issues: [] } });
const routes = (over: Routes = {}): Routes => ({
  [`GET /api/v1/projects/${P}`]: [{ status: 200, json: projectDetail }],
  [`GET /api/v1/structures/${projectDetail.structures[0]!.id}`]: [{ status: 200, json: { ...structureRevision, structure: lattice() } }],
  [`GET ${DRAFT}`]: [{ status: 200, json: clean }],
  [`POST ${COMMIT}`]: [{ status: 200, hang: true }],
  ...over,
});

/** Opens the editor and types into the first coordinate. */
async function edit(text: string, over: Routes = {}) {
  const app = await renderApp(<Structure projectId={P} />, routes(over));
  await expect.element(page.getByRole("button", { name: "Save", exact: true })).toBeVisible();
  const input = app.container.querySelector<HTMLInputElement>(`.ui-geometry input[id$="-x"]`)!;
  await userEvent.fill(page.elementLocator(input), text);
  await userEvent.tab();
  return app;
}

const save = () => page.getByRole("button", { name: "Save", exact: true }).click();
const settle = () => new Promise((resolve) => setTimeout(resolve, 500));

it("does not commit while a field is not a number", async () => {
  const app = await edit("abc");
  await save();
  await userEvent.keyboard("{Control>}s{/Control}");
  await settle();
  expect(await sent(app, "POST", COMMIT)).toHaveLength(0);
});

it("does not commit when sending the last edit finds a draft conflict, nor while it lasts", async () => {
  const app = await edit("0.25", {
    [`PUT ${DRAFT}`]: [problem(409, "conflict")],
    [`GET ${DRAFT}`]: [{ status: 200, json: clean }, { status: 200, json: { ...clean, rowVersion: 7 } }],
  });
  await save();
  await expect.element(page.getByText("The draft was changed elsewhere.")).toBeVisible();
  await save();
  await settle();
  expect(await sent(app, "POST", COMMIT)).toHaveLength(0);
});

it("commits once, however often Save is pressed while it is under way", async () => {
  const app = await edit("0.25", { [`PUT ${DRAFT}`]: [{ status: 200, json: { ...clean, rowVersion: 4 } }] });
  await save();
  await expect.poll(async () => (await sent(app, "POST", COMMIT)).length).toBe(1);
  await save();
  await settle();
  expect(await sent(app, "POST", COMMIT)).toHaveLength(1);
});
