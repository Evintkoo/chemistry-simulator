import { afterEach, expect, it } from "vitest";
import { err, ok } from "@bstudio/domain-core";
import { createApi, createClientLog, networkError } from "@bstudio/web-client";
import { structureRevision } from "../../../../../../tests/web/fixtures.ts";
import { startTestServer, type TestServer } from "../../../../../../tests/web/testServer.ts";
import { emptyMolecule } from "./moleculeForm.ts";
import { moleculeFlow, moleculeIntents, startingStructure, type Pending } from "./moleculePage.ts";

let server: TestServer | null = null;
afterEach(async () => {
  await server?.close();
  server = null;
});

const apiAt = (baseUrl: string) => createApi({
  baseUrl, fetchImpl: (input, init) => fetch(input, init),
  log: createClientLog({ level: "debug", now: () => 0 }), onServerVersion() {},
});

const problem = { type: "about:blank", title: "t", status: 422, code: "scientific_validation", detail: "d", traceId: "tr", recoverable: false, issues: [] };

it("reads every revision, oldest first", () => {
  const flow = moleculeFlow("p");
  expect(flow([])).toEqual({ effect: { call: "getProject", args: ["p"] } });
  const project = ok({ structures: [{ id: "b", createdAt: "2" }, { id: "a", createdAt: "1" }] });
  expect(flow([project])).toEqual({ effect: { call: "getStructure", args: ["a"] } });
  expect(flow([project, ok({ id: "a" })])).toEqual({ effect: { call: "getStructure", args: ["b"] } });
  expect(flow([project, ok({ id: "a" }), ok({ id: "b" })])).toEqual({
    done: { latest: { id: "b" }, revisions: [{ id: "a" }, { id: "b" }] },
  });
  expect(flow([ok({ structures: [] })])).toEqual({ done: { latest: null, revisions: [] } });
  expect(flow([err(networkError())])).toEqual({ error: networkError() });
});

it("applies a draft only when it is based on the newest revision", () => {
  const value = { ...emptyMolecule, charge: 2 };
  expect(startingStructure(null, null, emptyMolecule)).toEqual({ value: emptyMolecule, offered: null });
  expect(startingStructure({ baseRevisionId: null, value }, null, emptyMolecule)).toEqual({ value, offered: null });
  const stale = startingStructure({ baseRevisionId: "old", value }, structureRevision, emptyMolecule);
  expect(stale).toEqual({ value: structureRevision.structure, offered: value });
});

function intents(baseUrl: string) {
  const api = apiAt(baseUrl);
  const seen = { errors: [] as string[], pending: [] as (Pending | null)[], cleared: [] as unknown[], version: 0 };
  const action = {
    async run<T>(send: () => Promise<{ ok: true; value: T } | { ok: false; error: { code: string } }>, onOk?: (v: T) => void) {
      const r = await send();
      if (r.ok) onOk?.(r.value);
      else seen.errors.push(r.error.code);
    },
  };
  const made = moleculeIntents({
    api, projectId: "p", action, setPending: (p) => seen.pending.push(p),
    draft: { edit: (...args) => seen.cleared.push(args) }, setVersion: (update) => { seen.version = update(seen.version); },
  });
  return { api, seen, made };
}

it("commits the drawn molecule with its parent", async () => {
  server = await startTestServer({ "POST /api/v1/projects/p/structures": [{ status: 201, json: structureRevision }] });
  const { made, seen } = intents(server.url);
  await made.commit(emptyMolecule, "r1");
  expect(server.requests[0]!.body).toEqual({ source: "inline", structure: emptyMolecule, parentId: "r1" });
  expect(seen.cleared).toEqual([["structure", null]]);
  expect(seen.version).toBe(1);
});

it("logs a refused commit with exactly code and route", async () => {
  server = await startTestServer({ "POST /api/v1/projects/p/structures": [{ status: 422, json: problem }] });
  const { api, made, seen } = intents(server.url);
  await made.commit(emptyMolecule, null);
  const entry = api.log.entries().find((e) => e.event === "client_input_rejected");
  expect(Object.keys(entry ?? {}).sort()).toEqual(["code", "event", "level", "route", "ts"]);
  expect(seen).toEqual({ errors: ["scientific_validation"], pending: [], cleared: [], version: 0 });
});

it("reports a dead server for every call", async () => {
  const { made, seen } = intents("http://127.0.0.1:1");
  const pending = { preview: { importId: "i" }, options: { format: "molecule_xyz", units: "bohr", charge: 0, multiplicity: 1 } } as Pending;
  await made.commit(emptyMolecule, null);
  await made.preview(new Blob(["1\n\nH 0 0 0\n"]), { units: "bohr", charge: 0, multiplicity: 1 });
  await made.useImport(pending, null);
  expect(seen).toEqual({ errors: ["network", "network", "network"], pending: [], cleared: [], version: 0 });
});
