import type { QuantumStructure } from "@bstudio/contracts";
import { createApi, createClientLog } from "@bstudio/web-client";
import { afterEach, beforeEach, expect, it } from "vitest";
import { commands } from "vitest/browser";
import { projectDetail, projectList } from "../../../../../../tests/web/fixtures.ts";
import type { Routes } from "../../../../../../tests/web/testServer.ts";
import { renameForMolecule } from "./renameFlow.ts";
import { moleculeOf } from "./molecules.ts";

const servers: number[] = [];
beforeEach(() => localStorage.clear());
afterEach(async () => {
  for (const id of servers.splice(0)) await commands.stopServer(id);
  localStorage.clear();
});

const water: QuantumStructure = moleculeOf("water");
const methane: QuantumStructure = moleculeOf("methane");
const pid = projectDetail.id;
const project = (name: string, rowVersion: number) => ({ status: 200, json: { ...projectDetail, id: pid, name, edition: "quantum", rowVersion } });
const refused = { status: 422, json: { type: "about:blank", title: "t", status: 422, code: "unsupported", detail: "d", traceId: "tr", recoverable: false, issues: [] } };

async function run(routes: Routes, was = water, now = methane) {
  const server = await commands.startServer(routes);
  servers.push(server.id);
  await renameForMolecule(createApi({ baseUrl: server.url, fetchImpl: (url, init) => fetch(url, init), log: createClientLog({ level: "info", now: () => 0 }), onServerVersion: () => {} }), pid, was, now);
  return commands.serverRequests(server.id);
}
const patches = (requests: readonly { method: string; body: unknown }[]) => requests.filter((r) => r.method === "PATCH").map((r) => r.body);
const list = (names: string[]) => ({ status: 200, json: { items: names.map((name) => ({ ...projectList.items[0]!, name })), nextCursor: null } });

it("renames a simulation the app named, to a free name, and remembers the version it left", async () => {
  const requests = await run({
    [`GET /api/v1/projects/${pid}`]: [project("Water", 1)],
    "GET /api/v1/projects": [list(["Methane"])],
    [`PATCH /api/v1/projects/${pid}`]: [project("Methane 2", 2)],
  });
  expect(patches(requests)).toEqual([{ name: "Methane 2" }]);
  expect(localStorage.getItem(`bstudio.named.${pid}`)).toBe("2");
});

it("renames again after its own rename, but not after a person's change", async () => {
  localStorage.setItem(`bstudio.named.${pid}`, "3");
  const routes = (version: number) => ({
    [`GET /api/v1/projects/${pid}`]: [project("Water", version)],
    "GET /api/v1/projects": [list([])],
    [`PATCH /api/v1/projects/${pid}`]: [project("Methane", version + 1)],
  });
  expect(patches(await run(routes(3)))).toHaveLength(1);
  localStorage.setItem(`bstudio.named.${pid}`, "3");
  expect(patches(await run(routes(5)))).toEqual([]);
});

it("leaves a name a person typed, and the same molecule", async () => {
  expect(patches(await run({ [`GET /api/v1/projects/${pid}`]: [project("My study", 1)] }))).toEqual([]);
  expect(patches(await run({ [`GET /api/v1/projects/${pid}`]: [project("Water", 1)] }, water, water))).toEqual([]);
});

it("keeps the old name when the project or the names cannot be read, or the rename is refused", async () => {
  expect(patches(await run({ [`GET /api/v1/projects/${pid}`]: [refused] }))).toEqual([]);
  expect(patches(await run({ [`GET /api/v1/projects/${pid}`]: [project("Water", 1)], "GET /api/v1/projects": [refused] }))).toEqual([]);
  await run({ [`GET /api/v1/projects/${pid}`]: [project("Water", 1)], "GET /api/v1/projects": [list([])], [`PATCH /api/v1/projects/${pid}`]: [refused] });
  expect(localStorage.getItem(`bstudio.named.${pid}`)).toBeNull();
});
