import { afterEach, expect, it } from "vitest";
import { err, ok } from "@bstudio/domain-core";
import { createApi, createClientLog, networkError, sendOnce } from "@bstudio/web-client";
import { jobResponse, recipeRevision, recipeValidation } from "../../../../../../tests/web/fixtures.ts";
import { startTestServer, type TestServer } from "../../../../../../tests/web/testServer.ts";
import { designerFlow, designerIntents, submitFlow } from "./designerPage.ts";

let server: TestServer | null = null;
afterEach(async () => {
  await server?.close();
  server = null;
});

const input = { structureId: "s", action: "scf" as const, seed: 1, parameters: {}, inputs: [] };

it("loads the project, the draft and the structure", () => {
  const flow = designerFlow("p");
  const project = ok({ name: "Water", structures: [{ id: "s1", createdAt: "1" }, { id: "s2", createdAt: "2" }], recipes: [] });
  const draft = ok({ recipe: { baseRevisionId: null, value: { structureId: "s1", basis: "sto-3g" } } });
  expect(flow([])).toEqual({ effect: { call: "getProject", args: ["p"] } });
  expect(flow([project])).toEqual({ effect: { call: "getDraft", args: ["p"] } });
  expect(flow([project, draft])).toEqual({ effect: { call: "getStructure", args: ["s1"] } });
  expect(flow([project, draft, ok({ id: "s1" })])).toEqual({
    done: { structure: { id: "s1" }, draft: { structureId: "s1", basis: "sto-3g" }, recipeBase: null, name: "Water" },
  });
  expect(flow([project, ok({ recipe: null })])).toEqual({ effect: { call: "getStructure", args: ["s2"] } });
  expect(flow([ok({ name: "Water", structures: [], recipes: [] }), ok({ recipe: null })])).toEqual({ done: { structure: null, draft: null, recipeBase: null, name: "Water" } });
  const stale = ok({ name: "Water", structures: [], recipes: [{ id: "r", createdAt: "1" }] });
  expect(flow([stale, draft])).toEqual({ done: { structure: null, draft: null, recipeBase: "r", name: "Water" } });
  expect(flow([project, err(networkError())])).toEqual({ error: networkError() });
});

it("stores the recipe and then submits it", () => {
  const flow = submitFlow("p", input, "key-0001");
  expect(flow([])).toEqual({ effect: { call: "createRecipe", args: ["p", input] } });
  expect(flow([ok({ id: "r" })])).toEqual({
    effect: { call: "submitJob", args: ["p", { recipeId: "r", live: true }, { idempotencyKey: "key-0001" }] },
  });
  expect(flow([ok({ id: "r" }), ok({ attempt: { id: "a" } })])).toEqual({ done: { to: "/quantum/runs/a" } });
  expect(flow([err(networkError())])).toEqual({ error: networkError() });
});

function intents(baseUrl: string) {
  const api = createApi({
    baseUrl, fetchImpl: (i, init) => fetch(i, init),
    log: createClientLog({ level: "debug", now: () => 0 }), onServerVersion() {},
  });
  const seen = { errors: [] as string[], to: [] as object[], validations: [] as unknown[] };
  const action = {
    async run<T>(send: () => Promise<{ ok: true; value: T } | { ok: false; error: { code: string } }>, onOk?: (v: T) => void) {
      const r = await send();
      if (r.ok) onOk?.(r.value);
      else seen.errors.push(r.error.code);
    },
  };
  const made = designerIntents({
    api, projectId: "p", action, sendOnce, keys: new Map(), inFlight: new Set(),
    navigate: (o) => seen.to.push(o), setValidation: (v) => seen.validations.push(v),
  });
  return { api, made, seen };
}

it("submits once for a double click and goes to the run", async () => {
  server = await startTestServer({
    "POST /api/v1/projects/p/recipes": [{ status: 201, json: recipeRevision }],
    "POST /api/v1/projects/p/jobs": [{ status: 202, json: jobResponse }],
    "POST /api/v1/projects/p/recipes/validate": [{ status: 200, json: recipeValidation }],
  });
  const { made, seen } = intents(server.url);
  await Promise.all([made.submit(input), made.submit(input)]);
  expect(server.requests.map((r) => r.path)).toEqual(["/api/v1/projects/p/recipes", "/api/v1/projects/p/jobs"]);
  expect(seen.to).toEqual([{ to: `/quantum/runs/${jobResponse.attempt.id}` }]);
  await made.validate(input);
  expect(seen.validations).toEqual([recipeValidation]);
});

it("reports a dead server and logs code and route only", async () => {
  const { api, made, seen } = intents("http://127.0.0.1:1");
  await made.submit(input);
  await made.validate(input);
  expect(seen).toEqual({ errors: ["network", "network"], to: [], validations: [] });
  const entry = api.log.entries().find((e) => e.event === "client_input_rejected");
  expect(Object.keys(entry ?? {}).sort()).toEqual(["code", "event", "level", "route", "ts"]);
});

it("retries a submit whose reply was lost with the same recipe and key, so the job that exists is found", async () => {
  const unavailable = { type: "about:blank", title: "t", status: 503, code: "unavailable", detail: "d", traceId: "tr", recoverable: true, issues: [] };
  server = await startTestServer({
    "POST /api/v1/projects/p/recipes": [
      { status: 201, json: recipeRevision }, { status: 201, json: { ...recipeRevision, id: "00000000-0000-4000-8000-0000000000ff" } },
    ],
    "POST /api/v1/projects/p/jobs": [{ status: 503, json: unavailable }, { status: 202, json: jobResponse }],
  });
  const { made, seen } = intents(server.url);
  await made.submit(input);
  await made.submit(input);
  const jobs = server.requests.filter((r) => r.path === "/api/v1/projects/p/jobs");
  expect(jobs.map((r) => r.body)).toEqual([{ recipeId: recipeRevision.id, live: true }, { recipeId: recipeRevision.id, live: true }]);
  expect(jobs[1]!.headers["idempotency-key"]).toBe(jobs[0]!.headers["idempotency-key"]);
  expect(server.requests.filter((r) => r.path === "/api/v1/projects/p/recipes")).toHaveLength(1);
  expect(seen.to).toHaveLength(1);
});
