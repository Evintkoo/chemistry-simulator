import { afterEach, expect, it } from "vitest";
import { err, ok } from "@bstudio/domain-core";
import { createApi, createClientLog, networkError, sendOnce } from "@bstudio/web-client";
import { jobResponse } from "../../../../../../tests/web/fixtures.ts";
import { startTestServer, type TestServer } from "../../../../../../tests/web/testServer.ts";
import { runIntents, scfDataFlow } from "./scfPage.ts";

let server: TestServer | null = null;
afterEach(async () => {
  await server?.close();
  server = null;
});

const file = (name: string, shape: number[]) => ({ name, shape });

it("lists, then reads the trace and the orbital energies", () => {
  const flow = scfDataFlow("a");
  const trace = file("scf_trace.bsar", [1, 6]);
  const orbitals = file("orbital_energies.bsar", [2]);
  const list = {
    config: {}, artifacts: [trace, orbitals],
    manifest: { summary: { trace_columns: ["iter", "e_total", "delta_e", "delta_p", "residual", "diis_size"] } },
  };
  const rows = ok(new Float64Array([1, -1, NaN, 0.5, 0.1, 0]));
  const energies = new Float64Array([-0.5, 0.6]);
  expect(flow([])).toEqual({ effect: { call: "listArtifacts", args: ["a"] } });
  expect(flow([ok(list)])).toEqual({ effect: { call: "rows", args: [trace, 0, 1] } });
  expect(flow([ok(list), rows])).toEqual({ effect: { call: "rows", args: [orbitals, 0, 2] } });
  expect(flow([ok(list), rows, ok(energies)])).toEqual({
    done: { list, orbitalEnergies: energies, trace: [{ iter: 1, eTotal: -1, deltaE: null, deltaP: 0.5, residual: 0.1, diis: 0 }] },
  });
  const nonconverged = { ...list, artifacts: [trace] };
  expect(flow([ok(nonconverged), rows])).toMatchObject({ done: { orbitalEnergies: null } });
  const running = { config: {}, artifacts: [], manifest: null };
  expect(flow([ok(running)])).toEqual({ done: { list: running, trace: [], orbitalEnergies: null } });
  expect(flow([ok(list), err(networkError())])).toEqual({ error: networkError() });
});

function intents(baseUrl: string) {
  const api = createApi({
    baseUrl, fetchImpl: (i, init) => fetch(i, init),
    log: createClientLog({ level: "info", now: () => 0 }), onServerVersion() {},
  });
  const seen = { errors: [] as string[], to: [] as object[] };
  const action = {
    async run<T>(send: () => Promise<{ ok: true; value: T } | { ok: false; error: { code: string } }>, onOk?: (v: T) => void) {
      const r = await send();
      if (r.ok) onOk?.(r.value);
      else seen.errors.push(r.error.code);
    },
  };
  return { seen, made: runIntents({ api, action, sendOnce, keys: new Map(), navigate: (o) => seen.to.push(o) }) };
}

it("submits the stored recipe again and goes to the new run", async () => {
  server = await startTestServer({ "POST /api/v1/projects/p/jobs": [{ status: 202, json: jobResponse }] });
  const { made, seen } = intents(server.url);
  await made.runAgain("p", "r");
  expect(server.requests[0]!.body).toEqual({ recipeId: "r" });
  expect(server.requests[0]!.headers["idempotency-key"]).toBeDefined();
  expect(seen.to).toEqual([{ to: `/quantum/runs/${jobResponse.attempt.id}` }]);
});

it("reports a dead server", async () => {
  const { made, seen } = intents("http://127.0.0.1:1");
  await made.runAgain("p", "r");
  expect(seen).toEqual({ errors: ["network"], to: [] });
});

it("reads a trace of no shape as empty, and names no columns without a manifest", () => {
  const trace = { name: "scf_trace.bsar", shape: null };
  const list = { config: {}, artifacts: [trace], manifest: null };
  const flow = scfDataFlow("a");
  expect(flow([ok(list)])).toEqual({ effect: { call: "rows", args: [trace, 0, 0] } });
  expect(flow([ok(list), ok(new Float64Array(0))])).toEqual({ done: { list, trace: [], orbitalEnergies: null } });
});
