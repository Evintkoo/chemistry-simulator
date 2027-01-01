import { afterEach, expect, it } from "vitest";
import { page, userEvent } from "vitest/browser";
import { artifactListMd, jobList, jobResponse, projectDetail, projectList, recipeRevision, structureRevision } from "../../../../../tests/web/fixtures.ts";
import { cleanup, render } from "../../../../../packages/ui/src/testdata/render.tsx";
import { cleanupApp, renderApp, sent } from "../../app/testdata/app.tsx";
import { moduleWith } from "../../app/testModules.ts";
import { EXAMPLES } from "../../features/projects/model/examples.ts";
import { HomeRoute, HomeView, QUESTIONS, toContinue } from "./Home.tsx";

afterEach(async () => {
  cleanup();
  await cleanupApp();
});

const base = jobList.items[0]!;
const now = Date.parse("2026-12-31T12:00:00Z");
const job = (n: number, state: "running" | "succeeded" | "cancelled", finishedAt: string | null) => ({
  ...base,
  attempt: { ...base.attempt, id: `0190f000-0000-7000-8000-0000000000a${n}`, projectName: `Melt ${n}`, state, validity: state === "running" ? null : ("partial" as const), finishedAt },
});

const none = () => {};
const view = (jobs: typeof jobList.items, o: { offline?: boolean; failure?: string } = {}) => (
  <HomeView examples={EXAMPLES} questions={QUESTIONS} jobs={jobs} network={{ status: o.offline ? "offline" : "live", lastConfirmedAt: 0 }} now={now} busy={false}
    actionError={null} failure={o.failure ? { exampleId: "water", reason: o.failure } : null} onRun={none} onSetUp={none} onQuestion={none} onReload={none} />
);

it("offers to continue what runs, else what finished within a day with a verdict", () => {
  const old = job(1, "succeeded", "2026-12-29T12:00:00Z");
  const fresh = job(2, "succeeded", "2026-12-31T01:00:00Z");
  const running = job(3, "running", null);
  expect(toContinue([old, fresh, running], now)?.projectName).toBe("Melt 3");
  expect(toContinue([old, fresh], now)?.projectName).toBe("Melt 2");
  expect(toContinue([old, job(4, "cancelled", "2026-12-31T01:00:00Z")], now)).toBeNull();
});

it("shows the two kinds of examples and the questions, and nothing to go back to on the first visit", async () => {
  const { container } = render(view([]));
  await expect.element(page.getByRole("heading", { level: 1, name: "See atoms move and electrons settle" })).toBeVisible();
  expect([...container.querySelectorAll("h2")].map((h) => h.textContent)).toEqual(["Atoms in a box", "Molecules", "Questions you can answer"]);
  expect(container.querySelectorAll(".home-card")).toHaveLength(EXAMPLES.length);
  expect(container.querySelector(".home-continue")).toBeNull();
});

it("shows the last three runs with one chip each and the way to all of them", async () => {
  const jobs = [1, 2, 3, 4].map((n) => job(n, "succeeded", "2026-12-31T01:00:00Z"));
  const { container } = render(view(jobs));
  expect(container.querySelectorAll('ul[aria-label="Recent"] > li')).toHaveLength(3);
  expect(container.querySelectorAll('ul[aria-label="Recent"] .ui-badge')).toHaveLength(3);
  await expect.element(page.getByRole("link", { name: "All my simulations" })).toHaveAttribute("href", "/simulations");
  expect(container.querySelector(".home-continue")!.textContent).toContain("Melt 1");
});

it("on a phone keeps two examples of a kind until more are asked for", async () => {
  await page.viewport(390, 800);
  const { container } = render(view([]));
  const third = () => container.querySelectorAll(".home-card")[2]!.checkVisibility();
  expect(third()).toBe(false);
  await userEvent.click(page.getByRole("button", { name: /^More examples ?: Atoms in a box$/ }));
  await expect.poll(third).toBe(true);
  await page.viewport(1280, 800);
});

it("says why an example could not start, on its card", async () => {
  render(view([], { failure: "The disk is full." }));
  await expect.poll(() => document.querySelector('[role="alert"]')?.textContent).toContain("Could not start this example. The disk is full.");
  await expect.element(page.getByRole("button", { name: "Try again" })).toBeVisible();
});

it("disables everything that creates when the server is gone", async () => {
  render(view([], { offline: true }));
  await expect.element(page.getByRole("button", { name: /Run live/ }).first()).toHaveAttribute("aria-disabled", "true");
  await expect.element(page.getByRole("button", { name: QUESTIONS[0].text })).toBeDisabled();
});

it("sets up a simulation under a free name and goes where the flow says", async () => {
  const went: string[] = [];
  const refusal = { type: "about:blank", title: "t", status: 422, code: "unsupported", detail: "d", traceId: "tr", recoverable: false, issues: [] };
  const app = await renderApp(<HomeRoute modules={new Map([["quantum" as const, moduleWith()]])} onNavigate={(to) => went.push(to)} />, {
    "GET /api/v1/jobs": [{ status: 200, json: { items: [], nextCursor: null } }],
    "GET /api/v1/projects": [{ status: 200, json: { items: [{ ...projectList.items[0]!, name: "Water" }], nextCursor: null } }],
    "POST /api/v1/projects": [{ status: 201, json: projectDetail }],
    [`POST /api/v1/projects/${projectDetail.id}/structures`]: [{ status: 422, json: refusal }],
  });
  await userEvent.click(page.getByRole("button", { name: /^Set up ?: Electrons of a water/ }));
  await expect.poll(async () => (await sent(app, "POST", "/api/v1/projects"))[0]).toMatchObject({ body: { name: "Water 2", edition: "quantum" } });
  expect(went).toEqual([]);
});

const { attempt } = jobResponse;
const pid = projectDetail.id;

it.each([
  { question: QUESTIONS[0], action: "md", opens: `/materials/runs/${attempt.id}?study=temperature` },
  { question: QUESTIONS[1], action: "scf", opens: `/quantum/runs/${attempt.id}?study=bond` },
])("$question.text runs its example live and opens the study sheet of that run", async ({ question, action, opens }) => {
  const went: string[] = [];
  const app = await renderApp(<HomeRoute modules={new Map([[question.edition, moduleWith()]])} onNavigate={(to) => went.push(to)} />, {
    "GET /api/v1/jobs": [{ status: 200, json: { items: [], nextCursor: null } }],
    "GET /api/v1/projects": [{ status: 200, json: { items: [], nextCursor: null } }],
    "POST /api/v1/projects": [{ status: 201, json: projectDetail }],
    [`POST /api/v1/projects/${pid}/structures`]: [{ status: 201, json: structureRevision }],
    [`POST /api/v1/projects/${pid}/recipes`]: [{ status: 201, json: recipeRevision }],
    [`POST /api/v1/projects/${pid}/jobs`]: [{ status: 202, json: jobResponse }],
    // Only the example that has a speed of its own asks for it.
    [`PUT /api/v1/attempts/${attempt.id}/live-control`]: [{ status: 200, json: { paused: false, stepsPerSecond: 150 } }],
  });
  await userEvent.click(page.getByRole("button", { name: question.text }));
  // Five requests follow one another before the page moves on.
  await expect.poll(() => went, { timeout: 10_000 }).toEqual([opens]);
  expect((await sent(app, "POST", "/api/v1/projects"))[0]).toMatchObject({ body: { name: question.name, edition: question.edition } });
  expect((await sent(app, "POST", `/api/v1/projects/${pid}/recipes`))[0]).toMatchObject({ body: { action } });
  expect((await sent(app, "POST", `/api/v1/projects/${pid}/jobs`))[0]).toMatchObject({ body: { recipeId: recipeRevision.id, live: true } });
});

it("describes the recent runs from their files and says why an example could not be named", async () => {
  const recent = job(1, "succeeded", "2026-12-31T01:00:00Z");
  const went: string[] = [];
  const refused = { status: 422, json: { type: "about:blank", title: "t", status: 422, code: "unsupported", detail: "d", traceId: "tr", recoverable: false, issues: [] } };
  const app = await renderApp(<HomeRoute modules={new Map([["materials", moduleWith()]])} onNavigate={(to) => went.push(to)} />, {
    "GET /api/v1/jobs": [{ status: 200, json: { items: [recent], nextCursor: null } }],
    [`GET /api/v1/attempts/${recent.attempt.id}/artifacts`]: [{ status: 200, json: { ...artifactListMd, config: { action: "md", initial_temperature: 1.4, structure: { atoms: { ids: [1, 2] } } } } }],
    "GET /api/v1/projects": [refused],
  });
  await expect.element(page.getByText(/2 atoms/).first()).toBeVisible();
  await page.getByRole("button", { name: new RegExp(`^Run live ?: ${EXAMPLES[0]!.title}$`) }).click();
  await expect.element(page.getByText(/Could not start this example/)).toBeVisible();
  await page.getByRole("button", { name: "Try again" }).click();
  await expect.poll(async () => (await sent(app, "GET", "/api/v1/projects")).length).toBe(2);
  expect(went).toEqual([]);
});
