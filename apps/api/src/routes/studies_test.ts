import assert from "node:assert/strict";
import { startApi } from "../../../../tests/backend/helpers/api.ts";
import { assertEvent } from "../../../../tests/backend/helpers/logs.ts";
import { makeWorld } from "../../../../tests/backend/helpers/world.ts";
import { recipes } from "./recipes.ts";
import { structures } from "./structures.ts";
import { studies } from "./studies.ts";

const H2 = {
  schema: "structure.quantum/1",
  atoms: [{ id: 1, z: 1, xyz_bohr: [0, 0, 0] }, { id: 2, z: 1, xyz_bohr: [0, 0, 1.4] }],
  charge: 0,
  multiplicity: 1,
};

const SCF = {
  basis: { name: "sto-3g" },
  method: "rhf",
  scf: {
    guess: "core",
    energy_tol_hartree: 1e-10,
    density_rms_tol: 1e-8,
    residual_tol: 1e-8,
    max_iterations: 100,
    damping: 0,
    diis: true,
  },
  integrals: { provider: "dense", screening_threshold: 0 },
  algebra: { backend: "pure", overlap_eigenvalue_threshold: 1e-8 },
  execution: { backend: "scalar", threads: 1, memory_budget_mib: 256 },
};

Deno.test("a study creates all of its jobs or none, and comparisons are checked", async () => {
  const world = await makeWorld(import.meta.url);
  const api = startApi(world, [structures, recipes, studies]);
  const call = async (path: string, init: Parameters<typeof api.request>[1] = {}) => {
    const response = await api.request(`/api/v1${path}`, init);
    return { status: response.status, body: await response.json() };
  };
  const counts = async () =>
    (await world.sql`select (select count(*)::int from app.studies) as studies, (select count(*)::int from app.structure_revisions) as structures,
      (select count(*)::int from app.recipe_revisions) as recipes, (select count(*)::int from app.jobs) as jobs,
      (select count(*)::int from app.attempts) as attempts`)[0];
  try {
    const [{ id: pid }] = await world.sql<{ id: string }[]>`
      insert into app.projects (edition, name) values ('quantum', 'h2') returning id`;
    const structure = await call(`/projects/${pid}/structures`, {
      method: "POST",
      json: { source: "inline", structure: H2, parentId: null },
    });
    assert.equal(structure.status, 201);
    const recipe = await call(`/projects/${pid}/recipes`, {
      method: "POST",
      json: { structureId: structure.body.id, action: "scf", seed: 1, parameters: SCF, inputs: [] },
    });
    assert.equal(recipe.status, 201);
    const study = (distancesBohr: number[], key: string) =>
      call("/studies", {
        method: "POST",
        key,
        json: { projectId: pid, recipeId: recipe.body.id, kind: "bond_scan", distancesBohr },
      });

    const made = await study([1.4, 2.0], "scan-key-1");
    assert.equal(made.status, 202);
    assert.deepEqual(made.body.points.map((p: { label: unknown }) => p.label), [{ distanceBohr: 1.4 }, { distanceBohr: 2 }]);
    assertEvent(world.lines, "study_submitted", { kind: "bond_scan", count: 2 });
    assert.deepEqual((await call(`/studies/${made.body.id}`)).body, made.body);
    const replay = await study([1.4, 2.0], "scan-key-1");
    assert.equal(replay.body.id, made.body.id);
    assert.equal((await study([1.4, 2.5], "scan-key-1")).status, 409);
    assert.equal((await study([], "scan-key-0")).status, 400);

    // 62 queued: a 3-point study adds nothing.
    for (let i = 0; i < 60; i++) await world.seedResult([], { state: "queued" });
    const before = await counts();
    const full = await study([1.0, 1.1, 1.2], "scan-key-2");
    assert.equal(full.status, 429);
    assert.deepEqual(await counts(), before);

    const project = await world.seedResult([]);
    const second = await world.seedResult([], { projectId: project.projectId });
    const partial = await world.seedResult([], { validity: "partial" });
    await world.sql`update app.projects set name = 'x'`;
    const compare = (attemptIds: string[]) =>
      call("/comparisons", { method: "POST", json: { attemptIds, allowModelDifference: false } });
    assert.equal((await compare([project.attemptId, partial.attemptId])).status, 422);
    const compared = await compare([project.attemptId, second.attemptId]);
    assert.equal(compared.status, 201);
    assert.equal(compared.body.series.length, 2);
    assert.deepEqual((await call(`/comparisons/${compared.body.id}`)).body, compared.body);
    await world.sql`update app.projects set deleted_at = clock_timestamp(), purge_at = clock_timestamp() where id = ${project.projectId}`;
    assert.equal((await call(`/comparisons/${compared.body.id}`)).status, 404);
  } finally {
    await api.stop();
    await world.close();
  }
});

Deno.test("studies and comparisons of what is not there", async () => {
  const world = await makeWorld(import.meta.url);
  const api = startApi(world, [studies]);
  const call = async (path: string, init: Parameters<typeof api.request>[1] = {}) => {
    const response = await api.request(`/api/v1${path}`, init);
    return { status: response.status, body: await response.json() };
  };
  try {
    const study = (projectId: string, recipeId: string, key: string) =>
      call("/studies", { method: "POST", key, json: { projectId, recipeId, kind: "bond_scan", distancesBohr: [1] } });
    const run = await world.seedResult([{ name: "manifest.json", bytes: new TextEncoder().encode("{}") }]);
    const missing = crypto.randomUUID();
    assert.equal((await study("x", missing, "study-bad-id")).status, 404);
    assert.equal((await study(missing, missing, "study-no-project")).status, 404);
    assert.equal((await study(run.projectId, missing, "study-no-recipe")).status, 404);
    await world.sql`update app.projects set archived_at = clock_timestamp()`;
    assert.equal((await study(run.projectId, run.recipeId, "study-archived")).status, 409);
    assert.equal((await call(`/studies/${missing}`)).status, 404);
    assert.equal((await call(`/comparisons/${missing}`)).status, 404);

    const compare = (attemptIds: string[]) =>
      call("/comparisons", { method: "POST", json: { attemptIds, allowModelDifference: false } });
    assert.equal((await compare([run.attemptId, run.attemptId])).status, 400);
    assert.equal((await compare([run.attemptId, "x"])).status, 404);
    assert.equal((await compare([run.attemptId, missing])).status, 404);
    // A manifest without a summary compares as one with no numbers.
    const second = await world.seedResult([{ name: "manifest.json", bytes: new TextEncoder().encode("{}") }]);
    const compared = await compare([run.attemptId, second.attemptId]);
    assert.equal(compared.status, 201);
    assert.deepEqual(compared.body.series.map((s: { summary: unknown }) => s.summary), [{}, {}]);
  } finally {
    await api.stop();
    await world.close();
  }
});
