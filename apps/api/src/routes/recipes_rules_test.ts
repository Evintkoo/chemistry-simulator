// R2, Q7, Q8 and M10 through the real routes: the schema states the same limits, but the rule must answer
// with `scientific_validation` and its own path, never the schema's generic `validation`.
import assert from "node:assert/strict";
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

const H2 = {
  schema: "structure.quantum/1",
  atoms: [{ id: 1, z: 1, xyz_bohr: [0, 0, 0] }, { id: 2, z: 1, xyz_bohr: [0, 0, 1.4] }],
  charge: 0,
  multiplicity: 1,
};

const materials = {
  model: { kind: "lj_12_6", sigma: 1, epsilon: 1, cutoff: 2.5, cutoff_mode: "force_shift" },
  neighbors: { kind: "verlet", skin: 0.3 },
  initial_temperature: 1.2,
  remove_com: true,
  sampling: { warmup_steps: 100, thermo_stride: 10, trajectory_stride: 100 },
  execution: { backend: "scalar", threads: 1, memory_budget_mib: 1024 },
};
const MD = { ...materials, sampler: { kind: "nve", dt: 0.002, steps: 1000 } };
const rdf = (bins: number, r_max: number) => {
  const { sampler: _, ...rest } = MD;
  return { ...rest, definition: { kind: "rdf", bins, r_max } };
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
const AXES = [[0.5, 0, 0], [0, 0.5, 0], [0, 0, 0.5]];
const field = (shape: number[], axes = AXES) => ({
  ...SCF,
  quantity: "density",
  orbital_index: 0,
  grid: { origin: [-1, -1, -1], axes, shape },
});

Deno.test("limits the schema also states are reported by the domain rule", async () => {
  const world = await makeWorld(import.meta.url);
  const api = startApi(world, [structures, recipes]);
  const post = async (path: string, json: unknown) => {
    const response = await api.request(`/api/v1${path}`, { method: "POST", json });
    return { status: response.status, body: await response.json() };
  };

  async function project(edition: string, structure: unknown) {
    const [{ id }] = await world.sql<{ id: string }[]>`
      insert into app.projects (edition, name) values (${edition}, 'rules') returning id`;
    const made = await post(`/projects/${id}/structures`, { source: "inline", structure, parentId: null });
    assert.equal(made.status, 201);
    return { id, structureId: made.body.id as string };
  }

  /** An accepted run of a recipe, as far as the recipe routes look at it. */
  async function accepted(projectId: string, recipeId: string): Promise<string> {
    const key = crypto.randomUUID();
    const [{ id: jobId }] = await world.sql<{ id: string }[]>`
      insert into app.jobs (project_id, recipe_id, idempotency_key, request_sha256)
      values (${projectId}, ${recipeId}, ${key}, ${key}) returning id`;
    const [{ id }] = await world.sql<{ id: string }[]>`
      insert into app.attempts (job_id, attempt_no, state, validity) values (${jobId}, 1, 'succeeded', 'accepted') returning id`;
    await world.sql`insert into app.artifacts (attempt_id, name, kind, sha256, bytes, block_sha256, validity)
      values (${id}, 'manifest.json', 'manifest', ${"a".repeat(64)}, 0, '{}', 'accepted')`;
    return id;
  }

  type Case = [string, Record<string, unknown>, "ok" | { code: string; path: string }];

  async function check(pid: string, structureId: string, action: string, inputs: unknown[], cases: Case[]) {
    for (const [rule, parameters, expected] of cases) {
      const input = { structureId, action, seed: 1, parameters, inputs };
      const validated = await post(`/projects/${pid}/recipes/validate`, input);
      assert.equal(validated.status, 200, rule);
      const created = await post(`/projects/${pid}/recipes`, input);
      if (expected === "ok") {
        assert.equal(validated.body.ok, true, `${rule}: ${JSON.stringify(validated.body.issues)}`);
        assert.equal(created.status, 201, rule);
      } else {
        assert.equal(validated.body.ok, false, rule);
        assert.equal(validated.body.issues[0].path, expected.path, rule);
        assert.equal(created.status, 422, `${rule}: ${JSON.stringify(created.body)}`);
        assert.equal(created.body.code, "scientific_validation", rule);
        assert.equal(created.body.issues[0].path, expected.path, rule);
      }
    }
  }
  const refused = (path: string) => ({ code: "scientific_validation", path });
  const budget = (mib: number) => ({ ...MD, execution: { ...MD.execution, memory_budget_mib: mib } });
  const scf = (change: Record<string, unknown>) => ({ ...SCF, scf: { ...SCF.scf, ...change } });

  try {
    const solid = await project("materials", SOLID);
    // R2. (More than 32,768 atoms cannot be stored as a structure at all.)
    await check(solid.id, solid.structureId, "md", [], [
      ["R2 passing", budget(3584), "ok"],
      ["R2 above the engine total", budget(3585), refused("/execution/memory_budget_mib")],
      ["R2 above 4096", budget(4097), refused("/execution/memory_budget_mib")],
      ["R2 estimate above the budget", budget(1), refused("/execution/memory_budget_mib")],
    ]);
    const md = await post(`/projects/${solid.id}/recipes`, {
      structureId: solid.structureId,
      action: "md",
      seed: 1,
      parameters: MD,
      inputs: [],
    });
    const run = { name: "run", attemptId: await accepted(solid.id, md.body.id) };
    await check(solid.id, solid.structureId, "analyze", [run], [
      ["M10 passing, 10000 bins to half the box", rdf(10000, 5), "ok"],
      ["M10 bins 0", rdf(0, 2), refused("/definition/bins")],
      ["M10 bins 10001", rdf(10001, 2), refused("/definition/bins")],
      ["M10 r_max 0", rdf(10, 0), refused("/definition/r_max")],
      ["M10 r_max above half the box", rdf(10, 5.01), refused("/definition/r_max")],
    ]);

    const molecule = await project("quantum", H2);
    await check(molecule.id, molecule.structureId, "scf", [], [
      ["Q7 passing 1000", scf({ max_iterations: 1000 }), "ok"],
      ["Q7 passing 1", scf({ max_iterations: 1 }), "ok"],
      ["Q7 iterations 0", scf({ max_iterations: 0 }), refused("/scf/max_iterations")],
      ["Q7 iterations 1001", scf({ max_iterations: 1001 }), refused("/scf/max_iterations")],
      ["Q7 damping 1", scf({ damping: 1 }), refused("/scf/damping")],
      ["Q7 damping below 0", scf({ damping: -0.1 }), refused("/scf/damping")],
    ]);
    const base = await post(`/projects/${molecule.id}/recipes`, {
      structureId: molecule.structureId,
      action: "scf",
      seed: 1,
      parameters: SCF,
      inputs: [],
    });
    const input = { name: "scf", attemptId: await accepted(molecule.id, base.body.id) };
    await check(molecule.id, molecule.structureId, "field", [input], [
      ["Q8 passing 128", field([128, 1, 1]), "ok"],
      ["Q8 axis 0", field([0, 4, 4]), refused("/grid/shape")],
      ["Q8 axis 129", field([129, 4, 4]), refused("/grid/shape")],
      ["Q8 coplanar axes", field([4, 4, 4], [[1, 0, 0], [0, 1, 0], [1, 1, 0]]), refused("/grid/axes")],
    ]);
  } finally {
    await api.stop();
    await world.close();
  }
});
