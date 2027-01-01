import { afterEach, expect, it } from "vitest";
import { page } from "vitest/browser";
import { createApi, createClientLog } from "@bstudio/web-client";
import {
  artifactListRelax, attemptNonconverged, attemptSucceeded, jobResponse, projectDetail, recipeRevision, study,
} from "../../../../../../tests/web/fixtures.ts";
import type { Routes } from "../../../../../../tests/web/testServer.ts";
import { cleanupApp, renderApp, rowsRoute, sent } from "../../../app/testdata/app.tsx";
import { formationOf, VacancyStudy, vacancyStudyActions } from "./VacancyStudy.tsx";

afterEach(cleanupApp);

const template = study.points[0]!;
const vacancy = {
  ...study, kind: "vacancy" as const,
  points: [0, 1].map((flag) => ({
    ...template, index: flag, label: { vacancy: flag },
    attempt: { ...template.attempt, id: `a${flag}`, state: "nonconverged" as const, validity: "partial" as const },
  })),
};

it("shows a number only from a succeeded and accepted analysis", () => {
  const list = { ...artifactListRelax, manifest: { ...artifactListRelax.manifest!, summary: {
    vacancy_formation_energy: { value: 6, units: "epsilon" }, max_displacement: { value: 0.1, units: "sigma" },
  } } };
  const found = (state: "succeeded" | "running" | "failed", validity: "accepted" | "partial" | null) =>
    formationOf({ attempt: { ...attemptNonconverged, state, validity }, list: list as never });
  expect(found("succeeded", "accepted")).toEqual({ kind: "ready", energy: 6, maxDisplacement: 0.1 });
  expect(found("succeeded", "partial")).toEqual({ kind: "failed", state: "succeeded" });
  expect(found("running", null)).toEqual({ kind: "pending", state: "running" });
  expect(found("failed", null)).toEqual({ kind: "failed", state: "failed" });
  expect(formationOf(null)).toEqual({ kind: "none" });
});

it("disables the computation with the reason and shows no energy for a nonconverged pair", async () => {
  const view = await renderApp(<VacancyStudy study={vacancy} />, {
    "GET /api/v1/attempts/a0/artifacts": [{ status: 200, json: { ...artifactListRelax, artifacts: [] } }],
    "GET /api/v1/attempts/a1/artifacts": [{ status: 200, json: { ...artifactListRelax, artifacts: [] } }],
  });
  await expect.element(page.getByText("Relaxation did not converge (pristine)")).toBeVisible();
  expect(view.container.querySelector("[data-testid=vacancy_formation_energy]")).toBeNull();
});

it("reports a dead server", async () => {
  const api = createApi({
    baseUrl: "http://127.0.0.1:1", fetchImpl: (i, o) => fetch(i, o), log: createClientLog({ level: "info", now: () => 0 }),
    onServerVersion: () => {}, sleep: async () => {},
  });
  const got = await vacancyStudyActions(api).compute("p", artifactListRelax.config as never, "r", { pristine: "a", vacancy: "b" }, "k");
  expect(got.ok ? "ok" : got.error.code).toBe("network");
});

const named = (name: string) => artifactListRelax.artifacts.find((a) => a.name === name)!;
const settled = (flag: number) => ({
  ...artifactListRelax,
  artifacts: [...artifactListRelax.artifacts.filter((a) => a.name !== "manifest.json"),
    { ...named("ids.bsar"), id: `m${flag}`, name: "manifest.json", sha256: String(flag + 1).repeat(64), dtype: null, shape: null }],
});
const geometry = [
  ...[named("relax_trace.bsar")].map((a) => rowsRoute(a, Float64Array.from({ length: 1500 }, (_, i) => i))),
  rowsRoute(named("ids.bsar"), Uint32Array.from([1, 2, 3, 4])),
  rowsRoute(named("positions.bsar"), Float64Array.from({ length: 12 }, (_, i) => i / 10)),
];
const done = {
  ...vacancy,
  points: vacancy.points.map((p) => ({ ...p, attempt: { ...p.attempt, state: "succeeded" as const, validity: "accepted" as const } })),
};
const { structureId, action, configSha256, createdAt } = recipeRevision;
const project = { ...projectDetail, id: done.projectId, recipes: [{ id: done.points[0]!.attempt.recipeId, structureId, action, configSha256, createdAt }] };
const routes: Routes = {
  "GET /api/v1/attempts/a0/artifacts": [{ status: 200, json: settled(0) }],
  "GET /api/v1/attempts/a1/artifacts": [{ status: 200, json: settled(1) }],
  ...Object.assign({}, ...geometry),
};

it("computes the formation energy of a settled pair", async () => {
  const app = await renderApp(<div style={{ width: 1000 }}><VacancyStudy study={done} /></div>, {
    ...routes,
    "GET /api/v1/jobs": [{ status: 200, json: { items: [], nextCursor: null } }],
    [`GET /api/v1/projects/${done.projectId}`]: [{ status: 200, json: project }],
    [`POST /api/v1/projects/${done.projectId}/recipes`]: [{ status: 201, json: recipeRevision }],
    [`POST /api/v1/projects/${done.projectId}/jobs`]: [{ status: 202, json: jobResponse }],
  });
  const compute = page.getByRole("button", { name: "Compute formation energy" });
  await expect.element(compute, { timeout: 30_000 }).not.toHaveAttribute("aria-disabled", "true");
  await compute.click();
  await expect.poll(async () => (await sent(app, "POST", `/api/v1/projects/${done.projectId}/jobs`)).length, { timeout: 30_000 }).toBe(1);
}, 90_000);

it("shows the energy of the analysis already made of these two manifests", async () => {
  const analyze = { ...attemptSucceeded, id: "an", action: "analyze" as const };
  const found = {
    ...artifactListRelax, artifacts: [],
    config: { ...artifactListRelax.config, action: "analyze", definition: { kind: "vacancy_formation" },
      inputs: [{ name: "pristine", sha256: "1".repeat(64) }, { name: "vacancy", sha256: "2".repeat(64) }] },
    manifest: { ...artifactListRelax.manifest!, summary: { vacancy_formation_energy: { value: 6.5, units: "epsilon" } } },
  };
  const view = await renderApp(<div style={{ width: 1000 }}><VacancyStudy study={done} /></div>, {
    ...routes,
    "GET /api/v1/jobs": [
      { status: 200, json: { items: [], nextCursor: "c2" } }],
    "GET /api/v1/jobs?cursor=c2": [{ status: 200, json: { items: [{ ...jobResponse, attempt: analyze }], nextCursor: null } }],
    "GET /api/v1/attempts/an/artifacts": [{ status: 200, json: found }],
  });
  await expect.poll(() => view.container.querySelector('[data-testid="vacancy_formation_energy"]')?.getAttribute("data-value"), { timeout: 30_000 }).toBe("6.5");
  // Downloads sit under folds and below the pictures: every one of them is pressed where it is.
  const presses = (name: string) => [...view.container.querySelectorAll("button")].filter((b) => b.textContent === name);
  await expect.poll(() => presses("Download CSV").length, { timeout: 30_000 }).toBeGreaterThan(0);
  for (const name of ["Download CSV", "Download PNG"]) for (const button of presses(name)) button.click();
}, 90_000);

it("retries a point that did not succeed", async () => {
  const app = await renderApp(<VacancyStudy study={vacancy} />, {
    ...routes, "POST /api/v1/attempts/a0/retry": [{ status: 202, json: jobResponse }],
  });
  await page.getByRole("button", { name: /^Retry/ }).first().click({ timeout: 30_000 });
  await expect.poll(async () => (await sent(app, "POST", "/api/v1/attempts/a0/retry")).length, { timeout: 30_000 }).toBe(1);
}, 90_000);

it("waits for an analysis under way, and shows runs that state no validity", async () => {
  const unstated = { ...done, points: done.points.map((p) => ({ ...p, attempt: { ...p.attempt, validity: null } })) };
  const running = { ...attemptSucceeded, id: "an", action: "analyze" as const, state: "running" as const, validity: null };
  const found = {
    ...artifactListRelax, artifacts: [], manifest: null,
    config: { ...artifactListRelax.config, action: "analyze", definition: { kind: "vacancy_formation" },
      inputs: [{ name: "pristine", sha256: "1".repeat(64) }, { name: "vacancy", sha256: "2".repeat(64) }] },
  };
  await renderApp(<div style={{ width: 1000 }}><VacancyStudy study={done} /></div>, {
    ...routes,
    "GET /api/v1/jobs": [{ status: 200, json: { items: [{ ...jobResponse, attempt: running }], nextCursor: null } }],
    "GET /api/v1/attempts/an/artifacts": [{ status: 200, json: found }],
  });
  await expect.element(page.getByText("The analysis is already running").first(), { timeout: 30_000 }).toBeInTheDocument();
  await cleanupApp();
  await renderApp(<div style={{ width: 1000 }}><VacancyStudy study={unstated} /></div>, routes);
  await expect.element(page.getByRole("region", { name: "Vacancy final geometry" }), { timeout: 30_000 }).toBeVisible();
  await cleanupApp();
  await renderApp(<VacancyStudy study={{ ...done, points: [] }} />, {});
  await expect.element(page.getByRole("region", { name: "Formation energy" })).toBeVisible();
}, 90_000);

it("asks for the formation energy even when the project no longer lists the recipe", async () => {
  const app = await renderApp(<div style={{ width: 1000 }}><VacancyStudy study={done} /></div>, {
    ...routes,
    "GET /api/v1/jobs": [{ status: 200, json: { items: [], nextCursor: null } }],
    [`GET /api/v1/projects/${done.projectId}`]: [{ status: 200, json: { ...project, recipes: [] } }],
    [`POST /api/v1/projects/${done.projectId}/recipes`]: [{ status: 201, json: recipeRevision }],
    [`POST /api/v1/projects/${done.projectId}/jobs`]: [{ status: 202, json: jobResponse }],
  });
  const compute = page.getByRole("button", { name: "Compute formation energy" });
  await expect.element(compute, { timeout: 30_000 }).not.toHaveAttribute("aria-disabled", "true");
  await compute.click();
  await expect.poll(async () => (await sent(app, "POST", `/api/v1/projects/${done.projectId}/recipes`)).length, { timeout: 30_000 }).toBe(1);
}, 90_000);
