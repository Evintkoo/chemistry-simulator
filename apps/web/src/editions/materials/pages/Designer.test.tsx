import { afterEach, expect, it } from "vitest";
import { page, userEvent } from "vitest/browser";
import { createApi, createClientLog } from "@bstudio/web-client";
import {
  jobResponse, projectDetail, projectDraft, recipeRevision, recipeValidation, structureRevision,
} from "../../../../../../tests/web/fixtures.ts";
import type { Routes } from "../../../../../../tests/web/testServer.ts";
import { cleanupApp, renderApp, sent } from "../../../app/testdata/app.tsx";
import { toRecipeInput } from "../model/ljForm.ts";
import { lattice } from "../ui/testdata/lattice.ts";
import { inRouter } from "./testdata/router.tsx";
import { starterNve } from "../model/templates.ts";
import { designerActions, DesignerPage } from "./Designer.tsx";

afterEach(cleanupApp);

const parsed = toRecipeInput(starterNve, "s1");
if (!parsed.ok) throw new Error("starter does not parse");
const input = parsed.value;
const api = (baseUrl: string) => createApi({
  baseUrl, fetchImpl: (i, o) => fetch(i, o), log: createClientLog({ level: "info", now: () => 0 }),
  onServerVersion: () => {}, sleep: async () => {},
});

it("validates and submits, then navigates to the run", async () => {
  const { commands } = await import("vitest/browser");
  const server = await commands.startServer({
    "POST /api/v1/projects/p/recipes/validate": [{ status: 200, json: recipeValidation }],
    "POST /api/v1/projects/p/recipes": [{ status: 201, json: recipeRevision }],
    "POST /api/v1/projects/p/jobs": [{ status: 202, json: jobResponse }],
  });
  try {
    const went: string[] = [];
    const actions = designerActions(api(server.url), (to) => went.push(to));
    expect((await actions.validate("p", input)).ok).toBe(true);
    expect((await actions.submit("p", input, "key-1")).ok).toBe(true);
    expect(went).toEqual([`/materials/runs/${jobResponse.attempt.id}`]);
    const requests = (await commands.serverRequests(server.id)).filter((r) => r.method === "POST");
    expect(requests.map((r) => r.body)).toEqual([input, input, { recipeId: recipeRevision.id, live: true }]);
    expect(requests[2]!.headers["idempotency-key"]).toBe("key-1");
  } finally {
    await commands.stopServer(server.id);
  }
});

it("does not navigate when the server is dead", async () => {
  const went: string[] = [];
  const actions = designerActions(api("http://127.0.0.1:1"), (to) => went.push(to));
  expect((await actions.validate("p", input)).ok).toBe(false);
  expect((await actions.submit("p", input, "k")).ok).toBe(false);
  expect(went).toEqual([]);
});

it("shows the error state when the project cannot be read", async () => {
  const problem = { type: "about:blank", title: "t", status: 503, code: "unavailable", detail: "d", traceId: "tr", recoverable: true, issues: [] };
  const element = <DesignerPage projectId="p" navigate={() => {}} />;
  await renderApp(element, { "GET /api/v1/projects/p": [{ status: 503, json: problem }] });
  await expect.element(page.getByRole("alert")).toBeVisible();
});

const P = projectDetail.id;
const DRAFT = `/api/v1/projects/${P}/draft`;
const clean = { ...projectDraft, structure: null, recipe: null };
const problem = (status: number, code: string) => ({ status, json: {
  type: "about:blank", title: "t", status, code, detail: "d", traceId: "tr", recoverable: true, issues: [] } });

/** The designer with a router, after one edit of the seed. */
async function edited(over: Routes) {
  const routed = inRouter(<DesignerPage projectId={P} navigate={() => {}} />);
  const app = await renderApp(routed.element, {
    [`GET /api/v1/projects/${P}`]: [{ status: 200, json: projectDetail }],
    [`GET /api/v1/structures/${projectDetail.structures[0]!.id}`]: [{ status: 200, json: { ...structureRevision, structure: lattice() } }],
    [`GET ${DRAFT}`]: [{ status: 200, json: clean }],
    ...over,
  });
  await page.getByText("Advanced", { exact: true }).click();
  await userEvent.fill(page.getByRole("textbox", { name: "Seed" }), "7");
  return { ...app, history: routed.history };
}

it("shows a draft conflict, and keeps the user here until they choose to lose it", async () => {
  const app = await edited({
    [`PUT ${DRAFT}`]: [problem(409, "conflict")],
    [`GET ${DRAFT}`]: [{ status: 200, json: clean }, { status: 200, json: { ...clean, rowVersion: 7 } }],
  });
  await expect.element(page.getByText("The draft was changed elsewhere.")).toBeVisible();
  app.history.push("/elsewhere");
  await page.getByRole("button", { name: "Stay" }).click();
  expect(app.history.location.pathname).toBe("/");
  app.history.push("/elsewhere");
  await page.getByRole("button", { name: "Leave" }).click();
  await expect.poll(() => app.history.location.pathname).toBe("/elsewhere");
});

it("shows that the draft could not be saved, and retries", async () => {
  const app = await edited({ [`PUT ${DRAFT}`]: [problem(503, "unavailable"), { status: 200, json: { ...clean, rowVersion: 4 } }] });
  await expect.element(page.getByText("The draft could not be saved.")).toBeVisible();
  await page.getByRole("button", { name: "Retry saving" }).click();
  await expect.element(page.getByText("Saved", { exact: true })).toBeVisible();
  app.history.push("/elsewhere");
  await expect.poll(() => app.history.location.pathname).toBe("/elsewhere");
});

it("saves an edit that was not yet sent before leaving", async () => {
  const app = await edited({ [`PUT ${DRAFT}`]: [{ status: 200, json: { ...clean, rowVersion: 4 } }] });
  app.history.push("/elsewhere");
  await expect.poll(() => app.history.location.pathname).toBe("/elsewhere");
  expect(await sent(app, "PUT", DRAFT)).toHaveLength(1);
});
