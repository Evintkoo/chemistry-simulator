import { afterEach, expect, it } from "vitest";
import { page } from "vitest/browser";
import {
  artifactListMd, attemptSucceeded, comparison, jobResponse, projectDetail, recipeRevision,
} from "../../../../../../tests/web/fixtures.ts";
import { cleanupApp, renderApp, rowsRoute } from "../../../app/testdata/app.tsx";
import { CompareContent } from "./CompareContent.tsx";
import { inRouter } from "./testdata/router.tsx";

afterEach(cleanupApp);

it("shows the error and no number when the runs cannot be read", async () => {
  const app = await renderApp(inRouter(<CompareContent comparison={comparison} names={["A", "B"]} />).element);
  await expect.element(page.getByRole("alert")).toBeVisible();
  expect(app.container.querySelector("[data-value]")).toBeNull();
});

const [A, B] = comparison.series.map((s) => s.attemptId) as [string, string];
const named = (name: string) => artifactListMd.artifacts.find((a) => a.name === name)!;
const rows = { ...named("thermo.bsar"), id: "cmp-thermo", shape: [2, 5] };
const curve = { ...named("thermo.bsar"), id: "cmp-rdf", name: "rdf.bsar", shape: [2, 3] };
const number = (value: number, units: string) => ({ value, units });
const runList = {
  ...artifactListMd, artifacts: [rows, named("positions.bsar")],
  config: { ...artifactListMd.config, seed: 1 },
  manifest: { ...artifactListMd.manifest!, summary: { ...artifactListMd.manifest!.summary,
    cell_x: number(6, "sigma"), cell_y: number(6, "sigma"), cell_z: number(6, "sigma"),
    thermo_columns: ["step", "kinetic", "potential", "total", "temperature"] } },
};
const rdfList = { ...artifactListMd, artifacts: [curve], config: {} };
const attempt = (id: string, state: "running" | "succeeded" = "succeeded") =>
  ({ ...attemptSucceeded, id, state, validity: state === "succeeded" ? "accepted" as const : null });
const { id, structureId, action, configSha256, createdAt } = recipeRevision;
const project = { ...projectDetail, recipes: [{ id, structureId, action, configSha256, createdAt }] };
const P = attemptSucceeded.projectId;
const runs = {
  [`GET /api/v1/attempts/${A}`]: [{ status: 200, json: attempt(A) }],
  [`GET /api/v1/attempts/${B}`]: [{ status: 200, json: attempt(B) }],
  [`GET /api/v1/attempts/${A}/artifacts`]: [{ status: 200, json: runList }],
  [`GET /api/v1/attempts/${B}/artifacts`]: [{ status: 200, json: runList }],
  ...rowsRoute(rows, Float64Array.from([0, 1, -2, -1, 1.2, 100, 1.1, -2.1, -1, 1.19])),
};

it("draws the runs and computes their RDF, waiting for the analysis to end", async () => {
  const analysis = "00000000-0000-4000-8000-0000000000aa";
  const routed = inRouter(<div style={{ width: 1000 }}><CompareContent comparison={comparison} names={["A", "B"]} /></div>);
  const app = await renderApp(routed.element, {
    ...runs,
    [`GET /api/v1/projects/${P}`]: [{ status: 200, json: project }],
    [`POST /api/v1/projects/${P}/recipes`]: [{ status: 201, json: recipeRevision }],
    [`POST /api/v1/projects/${P}/jobs`]: [{ status: 202, json: { ...jobResponse, attempt: { ...jobResponse.attempt, id: analysis } } }],
    [`GET /api/v1/attempts/${analysis}`]: [{ status: 200, json: attempt(analysis, "running") }, { status: 200, json: attempt(analysis) }],
    [`GET /api/v1/attempts/${analysis}/artifacts`]: [{ status: 200, json: rdfList }],
    ...rowsRoute(curve, Float64Array.from([0.5, 1, 0.1, 1.5, 2, 0.1])),
  });
  await page.getByRole("button", { name: "Compute RDF for all runs" }).click({ timeout: 30_000 });
  await expect.poll(() => routed.history.location.search, { timeout: 30_000 }).toContain("rdf=");
  await expect.poll(() => app.container.textContent, { timeout: 30_000 }).toContain("g, run A");
  await page.getByRole("button", { name: /CSV/ }).first().click();
  await page.getByRole("button", { name: /PNG/ }).first().click();
}, 90_000);

it("says when an analysis named in the URL has no result", async () => {
  const routed = inRouter(<CompareContent comparison={comparison} names={["A", "B"]} />, `/?rdf=${A}:gone`);
  await renderApp(routed.element, {
    ...runs,
    "GET /api/v1/attempts/gone": [{ status: 200, json: { ...attempt("gone"), state: "failed", validity: null } }],
    "GET /api/v1/attempts/gone/artifacts": [{ status: 200, json: { ...rdfList, artifacts: [] } }],
  });
  await expect.element(page.getByText("An RDF analysis has no result.", { exact: false }), { timeout: 30_000 }).toBeVisible();
}, 60_000);

const problem = { status: 422, json: { type: "about:blank", title: "t", status: 422, code: "unsupported", detail: "d", traceId: "tr", recoverable: false, issues: [] } };

it("compares runs that stored no rows and no manifest, while the capabilities are unknown", async () => {
  const bare = { ...runList, artifacts: [], manifest: null };
  const routed = inRouter(<CompareContent comparison={comparison} names={[]} />);
  await renderApp(routed.element, { ...runs, "GET /api/v1/capabilities": [problem],
    [`GET /api/v1/attempts/${A}/artifacts`]: [{ status: 200, json: bare }], [`GET /api/v1/attempts/${B}/artifacts`]: [{ status: 200, json: bare }] });
  await expect.element(page.getByRole("button", { name: "Compute RDF for all runs" }), { timeout: 30_000 }).toHaveAttribute("aria-disabled", "true");
}, 60_000);

it.each([
  ["the job is refused", { [`POST /api/v1/projects/${P}/jobs`]: [problem] }],
  ["the analysis cannot be watched", {
    [`POST /api/v1/projects/${P}/jobs`]: [{ status: 202, json: { ...jobResponse, attempt: { ...jobResponse.attempt, id: "unwatched" } } }],
    "GET /api/v1/attempts/unwatched": [problem],
  }],
])("shows why an RDF was not computed when %s", async (_, over) => {
  const routed = inRouter(<CompareContent comparison={comparison} names={["A", "B"]} />);
  const app = await renderApp(routed.element, {
    ...runs, [`GET /api/v1/projects/${P}`]: [{ status: 200, json: project }],
    [`POST /api/v1/projects/${P}/recipes`]: [{ status: 201, json: recipeRevision }], ...over,
  });
  await page.getByRole("button", { name: "Compute RDF for all runs" }).click({ timeout: 30_000 });
  await expect.poll(() => app.container.textContent, { timeout: 30_000 }).toContain("unsupported");
  expect(routed.history.location.search).toBe("");
}, 90_000);
