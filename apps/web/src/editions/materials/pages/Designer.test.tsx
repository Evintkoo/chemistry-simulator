import { afterEach, expect, it } from "vitest";
import { page, userEvent } from "vitest/browser";
import { createApi, createClientLog } from "@bstudio/web-client";
import { box } from "../../../../../../packages/domain-core/src/recipe/fixtures.ts";
import {
  capabilities, jobResponse, projectDetail, projectDraft, recipeRevision, recipeValidation, structureRevision,
} from "../../../../../../tests/web/fixtures.ts";
import type { Routes } from "../../../../../../tests/web/testServer.ts";
import { cleanupApp, renderApp, sent } from "../../../app/testdata/app.tsx";
import { toRecipeInput } from "../model/ljForm.ts";
import { lattice } from "../ui/testdata/lattice.ts";
import { inRouter } from "./testdata/router.tsx";
import { starterNve } from "../model/templates.ts";
import { DesignerPanels, type DesignerPanelProps } from "../feature.ts";
import { Designer, designerActions, DesignerPage } from "./Designer.tsx";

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

const S = projectDetail.structures[0]!.id;
const click = (name: string) => page.getByRole("button", { name, exact: true }).click({ timeout: 30_000 });
const page422 = (code: string, issues: unknown[] = []) => ({ status: 422, json: {
  type: "about:blank", title: "t", status: 422, code, detail: "d", traceId: "tr", recoverable: false, issues } });

/** The designer on a lattice, with what its draft and the server answer. */
async function designer(over: Routes, draft: unknown = clean) {
  // 216 atoms on a cubic grid, large enough for the starting cutoff.
  const grid = box(216);
  const big = { ...grid, cell: [6.6, 6.6, 6.6],
    atoms: { ...grid.atoms, positions: grid.atoms.ids.map((_, i) => [i % 6, Math.floor(i / 6) % 6, Math.floor(i / 36)].map((v) => 1.1 * v)) } };
  const routed = inRouter(<div style={{ width: 1000 }}><Designer projectId={P} /></div>);
  const app = await renderApp(routed.element, {
    [`GET /api/v1/projects/${P}`]: [{ status: 200, json: projectDetail }],
    [`GET /api/v1/structures/${S}`]: [{ status: 200, json: { ...structureRevision, structure: big } }],
    [`GET ${DRAFT}`]: [{ status: 200, json: draft }],
    [`PUT ${DRAFT}`]: [{ status: 200, json: { ...clean, rowVersion: 4 } }],
    ...over,
  });
  return { ...app, history: routed.history };
}

it("says what the server answers to validate and to submit, then goes to the run", async () => {
  const issue = { path: "/seed", code: "invalid_value", message: "the server wants another seed" };
  const app = await designer({
    [`POST /api/v1/projects/${P}/recipes/validate`]: [
      { status: 200, json: { ...recipeValidation, ok: true, issues: [] } }, { status: 200, json: { ...recipeValidation, issues: [issue] } }],
    [`POST /api/v1/projects/${P}/recipes`]: [page422("validation", [issue]), { status: 201, json: recipeRevision }],
    [`POST /api/v1/projects/${P}/jobs`]: [{ status: 202, json: jobResponse }],
  });
  await click("Validate");
  await expect.element(page.getByText("The server accepts these settings")).toBeVisible();
  await click("Validate");
  await expect.element(page.getByText("The server refuses these settings")).toBeVisible();
  const submit = page.getByRole("button", { name: /^(Submit|Run)/ }).last();
  await page.getByText("Advanced", { exact: true }).click();
  // Any change drops what the server said, so that the settings can be sent again.
  await userEvent.fill(page.getByRole("textbox", { name: "Seed" }), "5");
  await submit.click();
  await expect.poll(() => app.container.textContent, { timeout: 30_000 }).toContain("the server wants another seed");
  await userEvent.fill(page.getByRole("textbox", { name: "Seed" }), "6");
  await submit.click();
  await expect.poll(() => app.history.location.pathname, { timeout: 30_000 }).toBe(`/materials/runs/${jobResponse.attempt.id}`);
}, 90_000);

it("offers the settings saved for an older structure, and changes template", async () => {
  const older = { baseRevisionId: "older", value: { ...starterNve, seed: "99" } };
  await designer({}, { ...clean, recipe: older });
  await click("Apply the older settings");
  await page.getByText("Advanced", { exact: true }).click();
  await expect.element(page.getByRole("textbox", { name: "Seed" })).toHaveValue("99");
  await userEvent.selectOptions(page.getByRole("combobox", { name: "Template" }), "mc");
  await expect.element(page.getByRole("textbox", { name: "Moves" })).toBeVisible();
}, 90_000);

it("takes the server's settings in a conflict", async () => {
  const theirs = { ...clean, rowVersion: 7, recipe: { baseRevisionId: S, value: { ...starterNve, seed: "41" } } };
  await designer({
    [`PUT ${DRAFT}`]: [problem(409, "conflict")],
    [`GET ${DRAFT}`]: [{ status: 200, json: clean }, { status: 200, json: theirs }],
  });
  await page.getByText("Advanced", { exact: true }).click({ timeout: 30_000 });
  await userEvent.fill(page.getByRole("textbox", { name: "Seed" }), "7");
  await click("Use server draft");
  await expect.element(page.getByRole("textbox", { name: "Seed" })).toHaveValue("41");
}, 90_000);

it("does not send settings that do not parse, and sends a run only once", async () => {
  const app = await designer({
    [`POST /api/v1/projects/${P}/recipes`]: [{ status: 201, json: recipeRevision }],
    [`POST /api/v1/projects/${P}/jobs`]: [{ status: 202, json: jobResponse }],
  });
  await page.getByText("Advanced", { exact: true }).click({ timeout: 30_000 });
  await userEvent.fill(page.getByRole("textbox", { name: "Seed" }), "x");
  await click("Validate");
  expect(await sent(app, "POST", `/api/v1/projects/${P}/recipes/validate`)).toHaveLength(0);
  await userEvent.fill(page.getByRole("textbox", { name: "Seed" }), "3");
  const run = page.getByRole("button", { name: "Run live" });
  await expect.element(run).not.toHaveAttribute("aria-disabled", "true");
  (run.element() as HTMLButtonElement).click();
  (run.element() as HTMLButtonElement).click();
  await expect.poll(() => app.history.location.pathname, { timeout: 30_000 }).toBe(`/materials/runs/${jobResponse.attempt.id}`);
  expect(await sent(app, "POST", `/api/v1/projects/${P}/jobs`)).toHaveLength(1);
}, 90_000);

it("starts from the plain settings when the server's draft holds none", async () => {
  await designer({ [`PUT ${DRAFT}`]: [problem(409, "conflict")],
    [`GET ${DRAFT}`]: [{ status: 200, json: clean }, { status: 200, json: { ...clean, rowVersion: 7 } }] });
  await page.getByText("Advanced", { exact: true }).click({ timeout: 30_000 });
  await userEvent.fill(page.getByRole("textbox", { name: "Seed" }), "7");
  await click("Use server draft");
  await expect.element(page.getByRole("textbox", { name: "Seed" })).toHaveValue(starterNve.seed);
}, 90_000);

it("hands the study panels the settings, parsed or not", async () => {
  const seen: { ok: boolean; seed: number }[] = [];
  const Panel = (p: DesignerPanelProps) => { seen.push({ ok: p.parameters.ok, seed: p.seed }); return <p>panel</p>; };
  const routed = inRouter(<DesignerPanels.Provider value={[Panel]}><DesignerPage projectId={P} navigate={() => {}} /></DesignerPanels.Provider>);
  await renderApp(routed.element, {
    [`GET /api/v1/projects/${P}`]: [{ status: 200, json: { ...projectDetail, structures: [] } }],
    [`GET ${DRAFT}`]: [{ status: 200, json: clean }],
    [`PUT ${DRAFT}`]: [{ status: 200, json: { ...clean, rowVersion: 4 } }],
  });
  await page.getByText("Advanced", { exact: true }).click({ timeout: 30_000 });
  await userEvent.fill(page.getByRole("textbox", { name: "Seed" }), "x");
  await expect.poll(() => seen.at(-1)).toEqual({ ok: false, seed: 0 });
  await userEvent.fill(page.getByRole("textbox", { name: "Seed" }), "5");
  await expect.poll(() => seen.at(-1)).toEqual({ ok: true, seed: 5 });
}, 90_000);

it("says why nothing can be submitted to a worker that does not offer it", async () => {
  await designer({ "GET /api/v1/capabilities": [{ status: 200, json: { ...capabilities, editions: capabilities.editions.map((e) => ({ ...e, actions: ["analyze"] })) } }] });
  await expect.element(page.getByRole("button", { name: "Run live" }), { timeout: 30_000 }).toHaveAttribute("aria-disabled", "true");
}, 60_000);
