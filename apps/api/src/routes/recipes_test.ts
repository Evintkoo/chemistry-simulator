import assert from "node:assert/strict";
import { sha256Hex } from "@bstudio/domain-core/base";
import { startApi } from "../../../../tests/backend/helpers/api.ts";
import { makeWorld } from "../../../../tests/backend/helpers/world.ts";
import { recipes } from "./recipes.ts";
import { structures } from "./structures.ts";

const SOLID = {
  schema: "structure.materials/1",
  cell: [10, 10, 10],
  species: ["A"],
  mass: 1,
  atoms: { ids: [1, 2], species_index: [0, 0], positions: [[1, 1, 1], [3, 1, 1]], images: [[0, 0, 0], [0, 0, 0]] },
  provenance: { kind: "lattice", params: {}, parent_sha256: null },
};

const md = (budget: number) => ({
  model: { kind: "lj_12_6", sigma: 1, epsilon: 1, cutoff: 2.5, cutoff_mode: "force_shift" },
  neighbors: { kind: "verlet", skin: 0.3 },
  initial_temperature: 1.2,
  remove_com: true,
  sampler: { kind: "nve", dt: 0.002, steps: 1000 },
  sampling: { warmup_steps: 100, thermo_stride: 10, trajectory_stride: 100 },
  execution: { backend: "scalar", threads: 1, memory_budget_mib: budget },
});

Deno.test("recipes are validated by the server and immutable", async () => {
  const world = await makeWorld(import.meta.url);
  const api = startApi(world, [structures, recipes]);
  const post = async (path: string, json: unknown) => {
    const response = await api.request(`/api/v1${path}`, { method: "POST", json });
    return { status: response.status, body: await response.json() };
  };
  const count = async () => (await world.sql<{ n: number }[]>`select count(*)::int as n from app.recipe_revisions`)[0].n;
  try {
    const [{ id: pid }] = await world.sql<{ id: string }[]>`
      insert into app.projects (edition, name) values ('materials', 'r') returning id`;
    const structure = await post(`/projects/${pid}/structures`, { source: "inline", structure: SOLID, parentId: null });
    const input = (budget = 1024) => ({
      structureId: structure.body.id,
      action: "md",
      seed: 7,
      parameters: md(budget),
      inputs: [],
    });

    const good = await post(`/projects/${pid}/recipes/validate`, input());
    assert.equal(good.status, 200);
    assert.equal(good.body.ok, true);
    assert.ok(good.body.estimate.memoryMib > 0);
    const bad = await post(`/projects/${pid}/recipes/validate`, {
      ...input(),
      parameters: { ...md(1024), sampling: { warmup_steps: 1001, thermo_stride: 10, trajectory_stride: 100 } },
    });
    assert.equal(bad.status, 200);
    assert.equal(bad.body.ok, false);
    assert.equal(await count(), 0);

    const made = await post(`/projects/${pid}/recipes`, input());
    assert.equal(made.status, 201);
    const [row] = await world.sql<{ config: Uint8Array; config_sha256: string; memory_budget_mib: number }[]>`
      select config, config_sha256, memory_budget_mib from app.recipe_revisions where id = ${made.body.id}`;
    assert.equal(await sha256Hex(row.config), row.config_sha256);
    assert.equal(made.body.configSha256, row.config_sha256);
    assert.equal(row.memory_budget_mib, 1024);

    // The engine of the tests has 4096 MiB, so 3584 is the most one run may ask for.
    assert.equal((await post(`/projects/${pid}/recipes`, input(3584))).status, 201);
    assert.equal((await post(`/projects/${pid}/recipes`, input(3585))).status, 422);

    // A failed reference row for this worker blocks; rows of other builds do not.
    const row_ = (status: string, engine: string) =>
      world.sql`insert into app.verifications values ('g', 'd', ${engine}, ${engine}, 1e-8, 1, ${status}, 'c')`;
    await row_("fail", "sha256:other");
    await row_("pass", world.engines[0].digest);
    assert.equal((await post(`/projects/${pid}/recipes`, input())).status, 201);
    await world.sql`update app.verifications set status = 'fail' where engine_digest = ${world.engines[0].digest}`;
    const blocked = await post(`/projects/${pid}/recipes`, input());
    assert.equal(blocked.status, 422);
    assert.equal(blocked.body.code, "unsupported");
    await world.sql`delete from app.verifications`;

    // An input of another project is not found.
    const foreign = await world.seedResult([]);
    const analyze = await post(`/projects/${pid}/recipes`, {
      structureId: structure.body.id,
      action: "analyze",
      seed: 1,
      parameters: { definition: { kind: "rdf", bins: 10, r_max: 2 } },
      inputs: [{ name: "run", attemptId: foreign.attemptId }],
    });
    assert.equal(analyze.status, 404);

    await Deno.remove(`${world.dataDir}/engines.json`);
    assert.equal((await post(`/projects/${pid}/recipes`, input())).status, 503);
  } finally {
    await api.stop();
    await world.close();
  }
});

Deno.test("what a recipe needs before it can be judged", async () => {
  const world = await makeWorld(import.meta.url);
  const api = startApi(world, [structures, recipes]);
  const post = async (path: string, json: unknown) => {
    const response = await api.request(`/api/v1${path}`, { method: "POST", json });
    return { status: response.status, body: await response.json() };
  };
  try {
    const [{ id: pid }] = await world.sql<{ id: string }[]>`
      insert into app.projects (edition, name) values ('materials', 'r') returning id`;
    const structure = await post(`/projects/${pid}/structures`, { source: "inline", structure: SOLID, parentId: null });
    const input = (change: Record<string, unknown> = {}) => ({
      structureId: structure.body.id,
      action: "md",
      seed: 7,
      parameters: md(1024),
      inputs: [],
      ...change,
    });
    const validate = (body: unknown) => post(`/projects/${pid}/recipes/validate`, body);
    assert.equal((await validate(input({ structureId: "x" }))).status, 404);
    assert.equal((await validate(input({ structureId: crypto.randomUUID() }))).status, 404);
    for (const attemptId of ["x", crypto.randomUUID()]) {
      assert.equal((await validate(input({ action: "analyze", inputs: [{ name: "run", attemptId }] }))).status, 404);
    }
    // A run without a manifest is no accepted result, whatever its row says.
    const bare = await world.seedResult([], { projectId: pid });
    const judged = await validate(input({ action: "analyze", inputs: [{ name: "pristine", attemptId: bare.attemptId }] }));
    assert.equal(judged.status, 200);
    assert.equal(judged.body.ok, false);

    await world.writeEngines(world.engines.filter((e) => e.edition === "quantum"));
    const none = await validate(input());
    assert.deepEqual([none.status, none.body.ok, none.body.issues[0].code], [200, false, "unsupported"]);
    await Deno.remove(`${world.dataDir}/engines.json`);
    assert.equal((await validate(input())).status, 503);
  } finally {
    await api.stop();
    await world.close();
  }
});
