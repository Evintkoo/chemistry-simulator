import { afterEach, expect, it } from "vitest";
import { page } from "vitest/browser";
import { artifactListMd, attemptSucceeded, jobResponse, projectDetail, recipeRevision } from "../../../../../../tests/web/fixtures.ts";
import { cleanupApp, renderApp, rowsRoute, sent } from "../../../app/testdata/app.tsx";
import { AnalysisRunView, ResultsView } from "./ResultsView.tsx";
import { inRouter } from "./testdata/router.tsx";

afterEach(cleanupApp);

it.each([
  ["results", ResultsView],
  ["analysis", AnalysisRunView],
])("%s shows the error and no number when the artifacts cannot be read", async (_, View) => {
  const { element } = inRouter(<View run={attemptSucceeded} />);
  const app = await renderApp(element);
  await expect.element(page.getByRole("alert")).toBeVisible();
  expect(app.container.querySelector("[data-value]")).toBeNull();
});

const run = { ...attemptSucceeded, action: "md" as const, validity: "accepted" as const };
const thermo = { ...artifactListMd.artifacts.find((a) => a.name === "thermo.bsar")!, shape: [4, 5] };
const value = (number: number, units: string) => ({ value: number, units });
const list = {
  ...artifactListMd,
  artifacts: artifactListMd.artifacts.map((a) => (a.id === thermo.id ? thermo : a)),
  manifest: { ...artifactListMd.manifest!, summary: {
    ...artifactListMd.manifest!.summary, cell_x: value(10, "sigma"), cell_y: value(10, "sigma"), cell_z: value(10, "sigma"),
  } },
};
const rows = Float64Array.from([0, 1, -2, -1, 1.2, 10, 1.1, -2.1, -1, 1.19, 20, 1.2, -2.2, -1, 1.21, 30, 1.3, -2.3, -1, 1.2]);
const artifacts = `GET /api/v1/attempts/${run.id}/artifacts`;
const routes = { [artifacts]: [{ status: 200, json: list }], ...rowsRoute(thermo, rows) };
const show = (extra: Parameters<typeof renderApp>[1] = {}, attempt = run, url = "/") =>
  renderApp(inRouter(<ResultsView run={attempt} />, url).element, { ...routes, ...extra });

it("shows the stored thermodynamics and computes an RDF of an accepted run", async () => {
  const app = await show({
    [`GET /api/v1/projects/${run.projectId}`]: [{ status: 200, json: { ...projectDetail, recipes: [{ ...projectDetail.recipes[0]!, id: run.recipeId }] } }],
    [`POST /api/v1/projects/${run.projectId}/recipes`]: [{ status: 201, json: recipeRevision }],
    [`POST /api/v1/projects/${run.projectId}/jobs`]: [{ status: 202, json: jobResponse }],
    [`GET /api/v1/attempts/${jobResponse.attempt.id}`]: [{ status: 200, json: jobResponse.attempt }],
  });
  await expect.poll(() => app.container.querySelectorAll("table").length, { timeout: 20_000 }).toBeGreaterThan(0);
  const buttons = page.getByRole("button", { name: /^Compute/ });
  await expect.element(buttons.first()).toBeEnabled();
  await buttons.first().click();
  await expect.poll(async () => (await sent(app, "POST", `/api/v1/projects/${run.projectId}/jobs`)).length).toBe(1);
});

it("says why an analysis cannot be computed for a run that is not accepted", async () => {
  await show({}, { ...run, action: "mc" as never, validity: "partial" as never });
  await expect.element(page.getByText("Only an accepted run can be analyzed").first()).toBeVisible();
});

it("shows a finished analysis and one that stored no rows", async () => {
  const rdf = { ...thermo, id: "00000000-0000-4000-8000-0000000000aa", name: "rdf.bsar", kind: "rdf", shape: [2, 3] };
  const done = { ...jobResponse.attempt, id: "00000000-0000-4000-8000-0000000000bb", state: "succeeded" as const, validity: "accepted" as const };
  const empty = { ...done, id: "00000000-0000-4000-8000-0000000000cc" };
  const app = await show({
    [`GET /api/v1/attempts/${done.id}`]: [{ status: 200, json: done }],
    [`GET /api/v1/attempts/${done.id}/artifacts`]: [{ status: 200, json: { ...list, artifacts: [rdf] } }],
    ...rowsRoute(rdf, Float64Array.from([1, 0.5, 0.1, 2, 1.5, 0.1])),
    [`GET /api/v1/attempts/${empty.id}`]: [{ status: 200, json: empty }],
    [`GET /api/v1/attempts/${empty.id}/artifacts`]: [{ status: 200, json: { ...list, artifacts: [] } }],
  }, run, `/?rdf=${done.id}&msd=${empty.id}`);
  await expect.poll(() => app.container.textContent, { timeout: 20_000 }).toContain("Not available: the analysis stored no rows");
  await expect.poll(() => app.container.textContent, { timeout: 20_000 }).toContain("g_stderr");
  const csv = page.getByRole("button", { name: "Download CSV" });
  await expect.poll(() => csv.elements().length).toBeGreaterThan(1);
  for (const button of csv.elements()) (button as HTMLButtonElement).click();
});

it("says a run without thermodynamic rows has none, and shows why a read failed", async () => {
  await show({ [artifacts]: [{ status: 200, json: { ...list, artifacts: [] } }] });
  await expect.element(page.getByText("This run has no stored thermodynamic rows.")).toBeVisible();
  cleanupApp();
  await show({ [`GET /api/v1/artifacts/${thermo.id}/data`]: [{ status: 500, json: { type: "about:blank", title: "x", status: 500, code: "integrity" } }] });
  await expect.element(page.getByRole("alert").last()).toBeVisible();
});

it("shows what an analysis run stored, or that it stored nothing", async () => {
  await renderApp(inRouter(<AnalysisRunView run={run} />).element, { [artifacts]: [{ status: 200, json: { ...list, artifacts: [] } }] });
  await expect.element(page.getByText("This analysis stored no RDF or MSD.")).toBeVisible();
});

const problem = { type: "about:blank", title: "t", status: 422, code: "unsupported", detail: "d", traceId: "tr", recoverable: false, issues: [] };

it("saves the thermodynamics, and does not offer an analysis while the capabilities are unknown", async () => {
  const app = await show({ "GET /api/v1/capabilities": [{ status: 422, json: problem }] });
  const presses = (name: string) => [...app.container.querySelectorAll("button")].filter((b) => b.textContent === name);
  await expect.poll(() => presses("Download PNG").length, { timeout: 30_000 }).toBeGreaterThan(0);
  for (const name of ["Download CSV", "Download PNG"]) for (const button of presses(name)) button.click();
  await expect.element(page.getByRole("button", { name: /^Compute/ }).first()).toHaveAttribute("aria-disabled", "true");
}, 60_000);

it("shows that an analysis could not be read", async () => {
  const done = { ...jobResponse.attempt, id: "00000000-0000-4000-8000-0000000000bb", state: "succeeded" as const, validity: "accepted" as const };
  const app = await show({
    [`GET /api/v1/attempts/${done.id}`]: [{ status: 200, json: done }],
    [`GET /api/v1/attempts/${done.id}/artifacts`]: [{ status: 422, json: problem }],
  }, run, `/?rdf=${done.id}`);
  await expect.poll(() => app.container.textContent, { timeout: 30_000 }).toContain("unsupported");
}, 60_000);

it.each([["results", ResultsView], ["analysis", AnalysisRunView]])("%s reads a failed artifact list again", async (_, View) => {
  const app = await renderApp(inRouter(<View run={run} />).element, { [artifacts]: [{ status: 422, json: problem }] });
  await page.getByRole("button", { name: "Retry" }).click();
  await expect.poll(async () => (await sent(app, "GET", `/api/v1/attempts/${run.id}/artifacts`)).length).toBeGreaterThan(1);
});

it("shows the analysis an analysis run stored", async () => {
  const msd = { ...thermo, id: "00000000-0000-4000-8000-0000000000dd", name: "msd.bsar", kind: "msd", shape: [2, 2] };
  const analyze = { ...run, action: "analyze" as never };
  const app = await renderApp(inRouter(<AnalysisRunView run={analyze} />).element, {
    [artifacts]: [{ status: 200, json: { ...list, artifacts: [msd] } }],
    [`GET /api/v1/attempts/${run.id}`]: [{ status: 200, json: analyze }],
    ...rowsRoute(msd, Float64Array.from([0, 0, 1, 2])),
  });
  const presses = (name: string) => [...app.container.querySelectorAll("button")].filter((b) => b.textContent === name);
  await expect.poll(() => presses("Download PNG").length, { timeout: 30_000 }).toBeGreaterThan(0);
  for (const name of ["Download CSV", "Download PNG"]) for (const button of presses(name)) button.click();
}, 60_000);
