import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { ROUTES } from "../../../contracts/src/api.ts";
import { startTestServer, type TestServer } from "../../../../tests/web/testServer.ts";
import { createClientLog } from "../clientLog.ts";
import { type Api, createApi } from "./endpoints.ts";

type Row = {
  route: string;
  call(api: Api): Promise<unknown>;
  path: string;
  query?: Record<string, string>;
  headers?: Record<string, string>;
  body?: unknown;
};

const draft = { structure: { a: 1 }, recipe: null };
const recipe = { structureId: "s1", action: "md" as const, seed: 1, parameters: {}, inputs: [] };
const key = { idempotencyKey: "k" };
const keyHeader = { "idempotency-key": "k" };

const rows: Row[] = [
  { route: "GET /capabilities", call: (a) => a.capabilities(), path: "/capabilities" },
  { route: "GET /projects", call: (a) => a.listProjects({ edition: "materials", deleted: true }), path: "/projects", query: { edition: "materials", deleted: "true" } },
  { route: "POST /projects", call: (a) => a.createProject({ name: "n", edition: "quantum" }), path: "/projects", body: { name: "n", edition: "quantum" } },
  { route: "GET /projects/:pid", call: (a) => a.getProject("p 1"), path: "/projects/p%201" },
  { route: "PATCH /projects/:pid", call: (a) => a.updateProject("p1", { name: "m" }, { ifMatch: 2 }), path: "/projects/p1", headers: { "if-match": "2" }, body: { name: "m" } },
  { route: "DELETE /projects/:pid", call: (a) => a.deleteProject("p1"), path: "/projects/p1" },
  { route: "POST /projects/:pid/restore", call: (a) => a.restoreProject("p1"), path: "/projects/p1/restore" },
  { route: "GET /projects/:pid/draft", call: (a) => a.getDraft("p1"), path: "/projects/p1/draft" },
  { route: "PUT /projects/:pid/draft", call: (a) => a.putDraft("p1", draft, { ifMatch: 0 }), path: "/projects/p1/draft", headers: { "if-match": "0" }, body: draft },
  { route: "POST /projects/:pid/structures", call: (a) => a.createStructure("p1", { parentId: null, source: "import", importId: "i1", options: { format: "xyz", units: "lj_reduced" } }), path: "/projects/p1/structures", body: { parentId: null, source: "import", importId: "i1", options: { format: "xyz", units: "lj_reduced" } } },
  { route: "GET /structures/:rid", call: (a) => a.getStructure("s1"), path: "/structures/s1" },
  { route: "POST /projects/:pid/recipes/validate", call: (a) => a.validateRecipe("p1", recipe), path: "/projects/p1/recipes/validate", body: recipe },
  { route: "POST /projects/:pid/recipes", call: (a) => a.createRecipe("p1", recipe), path: "/projects/p1/recipes", body: recipe },
  { route: "POST /projects/:pid/jobs", call: (a) => a.submitJob("p1", { recipeId: "r1" }, key), path: "/projects/p1/jobs", headers: keyHeader, body: { recipeId: "r1" } },
  { route: "GET /jobs", call: (a) => a.listJobs({ state: "running", projectId: "p1" }), path: "/jobs", query: { state: "running", projectId: "p1" } },
  { route: "GET /attempts/:aid", call: (a) => a.getAttempt("a1"), path: "/attempts/a1" },
  { route: "POST /attempts/:aid/cancel", call: (a) => a.cancelAttempt("a1"), path: "/attempts/a1/cancel" },
  { route: "POST /attempts/:aid/retry", call: (a) => a.retryAttempt("a1", key), path: "/attempts/a1/retry", headers: keyHeader },
  { route: "POST /attempts/:aid/resume", call: (a) => a.resumeAttempt("a1", key), path: "/attempts/a1/resume", headers: keyHeader },
  { route: "GET /attempts/:aid/artifacts", call: (a) => a.listArtifacts("a1"), path: "/attempts/a1/artifacts" },
  { route: "POST /comparisons", call: (a) => a.createComparison({ attemptIds: ["a1", "a2"], allowModelDifference: false }), path: "/comparisons", body: { attemptIds: ["a1", "a2"], allowModelDifference: false } },
  { route: "GET /comparisons/:id", call: (a) => a.getComparison("c1"), path: "/comparisons/c1" },
  { route: "POST /studies", call: (a) => a.createStudy({ projectId: "p1", recipeId: "r1", kind: "vacancy", atomId: 3 }, key), path: "/studies", headers: keyHeader, body: { projectId: "p1", recipeId: "r1", kind: "vacancy", atomId: 3 } },
  { route: "GET /studies/:sid", call: (a) => a.getStudy("y1"), path: "/studies/y1" },
  { route: "POST /exports", call: (a) => a.createExport({ attemptIds: ["a1"] }, key), path: "/exports", headers: keyHeader, body: { attemptIds: ["a1"] } },
  { route: "GET /exports/:id", call: (a) => a.getExport("x1"), path: "/exports/x1" },
  { route: "GET /preferences", call: (a) => a.getPreferences(), path: "/preferences" },
  { route: "PATCH /preferences", call: (a) => a.updatePreferences({ theme: "dark" }, { ifMatch: 1 }), path: "/preferences", headers: { "if-match": "1" }, body: { theme: "dark" } },
  { route: "POST /diagnostics/export", call: (a) => a.exportDiagnostics({ attemptIds: [] }), path: "/diagnostics/export", body: { attemptIds: [] } },
  { route: "GET /attempts/:aid/live-control", call: (a) => a.getLiveControl("a1"), path: "/attempts/a1/live-control" },
  { route: "PUT /attempts/:aid/live-control", call: (a) => a.setLiveControl("a1", { paused: true, stepsPerSecond: 0 }), path: "/attempts/a1/live-control", body: { paused: true, stepsPerSecond: 0 } },
  { route: "GET /health/live", call: (a) => a.healthLive(), path: "/health/live" },
  { route: "GET /health/ready", call: (a) => a.healthReady(), path: "/health/ready" },
];
const builders: Record<string, (api: Api) => string> = {
  "GET /attempts/:aid/events": (a) => a.eventsUrl("a1", 4),
  "GET /attempts/:aid/live": (a) => a.liveUrl("a1"),
  "GET /artifacts/:id/data": (a) => a.artifactDataUrl("f1", 1, 2),
  "GET /exports/:id/download": (a) => a.exportDownloadUrl("x1"),
};
const IMPORT_ROUTE = "POST /projects/:pid/imports";

let server: TestServer;
let api: Api;

beforeAll(async () => {
  // 204 everywhere: this file checks what is sent, so no body has to match a schema.
  const method = (route: string) => route.split(" ")[0];
  const routes = Object.fromEntries([
    ...rows.map((r) => [`${method(r.route)} /api/v1${r.path}`, [{ status: 204 }]]),
    ["POST /api/v1/projects/p1/imports", [{ status: 204 }]],
  ]);
  server = await startTestServer(routes);
  api = createApi({ baseUrl: server.url, fetchImpl: fetch, log: createClientLog({ level: "info", now: () => 0 }), onServerVersion: () => {} });
});
afterAll(() => server.close());

describe("endpoints", () => {
  it.each(rows)("$route", async (row) => {
    expect(await row.call(api)).toEqual({ ok: true, value: undefined });
    const sent = server.requests.at(-1);
    expect(sent?.method).toBe(row.route.split(" ")[0]);
    expect(sent?.path).toBe(`/api/v1${row.path}`);
    expect(sent?.query).toEqual(row.query ?? {});
    expect(sent?.headers).toMatchObject(row.headers ?? {});
    expect(sent?.body).toEqual(row.body ?? null);
  });

  it(IMPORT_ROUTE, async () => {
    await api.importStructure("p1", { file: new Blob(["2\n"]), options: { format: "xyz", units: "lj_reduced" } });
    const sent = server.requests.at(-1);
    expect(sent?.path).toBe("/api/v1/projects/p1/imports");
    expect(sent?.headers["content-type"]).toMatch(/^multipart\/form-data/);
    expect(sent?.body).toContain('name="file"');
    expect(sent?.body).toContain('{"format":"xyz","units":"lj_reduced"}');
  });

  it("builds the URLs", () => {
    const at = (route: string) => builders[route]?.(api).replace(server.url, "");
    expect(at("GET /attempts/:aid/events")).toBe("/api/v1/attempts/a1/events?after=4");
    expect(at("GET /attempts/:aid/live")).toBe("/api/v1/attempts/a1/live");
    expect(at("GET /artifacts/:id/data")).toBe("/api/v1/artifacts/f1/data?offset=1&count=2");
    expect(at("GET /exports/:id/download")).toBe("/api/v1/exports/x1/download");
  });

  it("covers exactly ROUTES", () => {
    const covered = [...rows.map((r) => r.route), ...Object.keys(builders), IMPORT_ROUTE];
    expect(covered.sort()).toEqual(ROUTES.map((r) => `${r.method} ${r.path}`).sort());
  });
});

it("asks for a live rerun in the body of a retry", async () => {
  const before = server.requests.length;
  await api.retryAttempt("a1", { idempotencyKey: "k", live: true });
  expect(server.requests[before]!.body).toEqual({ live: true });
});
