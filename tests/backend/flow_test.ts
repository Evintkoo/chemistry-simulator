// The whole backend. The first test needs only the API; the others start both processes and need the Linux
// test image (tests/backend/run.py).
import assert from "node:assert/strict";
import { ROUTES } from "@bstudio/contracts";
import { purgeOne } from "../../apps/scheduler/src/purge.ts";
import { diagnostics } from "../../apps/api/src/routes/diagnostics.ts";
import { artifacts } from "../../apps/api/src/routes/artifacts.ts";
import { capabilityRoutes } from "../../apps/api/src/capabilities.ts";
import { drafts } from "../../apps/api/src/routes/drafts.ts";
import { events } from "../../apps/api/src/routes/events.ts";
import { exports } from "../../apps/api/src/routes/exports.ts";
import { health } from "../../apps/api/src/routes/health.ts";
import { jobs } from "../../apps/api/src/routes/jobs.ts";
import { live } from "../../apps/api/src/routes/live.ts";
import { preferences } from "../../apps/api/src/routes/preferences.ts";
import { projects } from "../../apps/api/src/routes/projects.ts";
import { recipes } from "../../apps/api/src/routes/recipes.ts";
import { structures } from "../../apps/api/src/routes/structures.ts";
import { studies } from "../../apps/api/src/routes/studies.ts";
import { startApi } from "./helpers/api.ts";
import { client } from "./helpers/client.ts";
import { assertNoSecrets } from "./helpers/logs.ts";
import { makeWorld, type SeededResult, type World } from "./helpers/world.ts";

const MOUNTS = [
  health,
  capabilityRoutes,
  preferences,
  diagnostics,
  projects,
  drafts,
  structures,
  recipes,
  jobs,
  events,
  live,
  artifacts,
  studies,
  exports,
];

const SOLID = {
  schema: "structure.materials/1",
  cell: [10, 10, 10],
  species: ["A"],
  mass: 1,
  atoms: { ids: [1, 2], species_index: [0, 0], positions: [[1, 1, 1], [3, 1, 1]], images: [[0, 0, 0], [0, 0, 0]] },
  provenance: { kind: "lattice", params: {}, parent_sha256: null },
};

const MD = {
  model: { kind: "lj_12_6", sigma: 1, epsilon: 1, cutoff: 2.5, cutoff_mode: "force_shift" },
  neighbors: { kind: "verlet", skin: 0.3 },
  initial_temperature: 1.2,
  remove_com: true,
  sampler: { kind: "nve", dt: 0.002, steps: 1000 },
  sampling: { warmup_steps: 100, thermo_stride: 10, trajectory_stride: 100 },
  execution: { backend: "scalar", threads: 1, memory_budget_mib: 1024 },
};

const rowCounts = async (world: World) =>
  (await world.sql`
    select (select count(*)::int from app.projects) as projects, (select count(*)::int from app.structure_revisions) as structures,
      (select count(*)::int from app.recipe_revisions) as recipes, (select count(*)::int from app.jobs) as jobs,
      (select count(*)::int from app.attempts) as attempts, (select count(*)::int from app.studies) as studies,
      (select count(*)::int from app.comparisons) as comparisons, (select count(*)::int from app.exports) as exports,
      (select count(*)::int from app.drafts) as drafts, (select sum(row_version)::int from app.projects) as versions,
      (select row_version from app.preferences) as preferences`)[0];

Deno.test("every route: foreign origin changes nothing, a deleted project is gone", async () => {
  const world = await makeWorld(import.meta.url);
  const api = startApi(world, MOUNTS);
  try {
    const run: SeededResult = await world.seedResult([{ name: "a.bin", bytes: new Uint8Array([1, 2, 3]) }]);
    const other = await world.seedResult([]);
    const [{ id: studyId }] = await world.sql<{ id: string }[]>`
      insert into app.studies (project_id, kind, plan, idempotency_key, request_sha256)
      values (${run.projectId}, 'sweep', '{"labels":[]}', 'study-key-flow', 'r') returning id`;
    const [{ id: comparisonId }] = await world.sql<{ id: string }[]>`
      insert into app.comparisons (attempt_ids, result) values (${[run.attemptId, other.attemptId]}::uuid[], '{}') returning id`;
    const [{ id: exportId }] = await world.sql<{ id: string }[]>`
      insert into app.exports (attempt_ids, idempotency_key, request_sha256)
      values (${[run.attemptId]}::uuid[], 'export-key-flow', 'r') returning id`;

    const p = `/projects/${run.projectId}`;
    const a = `/attempts/${run.attemptId}`;
    const pair = [run.attemptId, other.attemptId];
    const recipe = { structureId: run.structureId, action: "md", seed: 1, parameters: MD, inputs: [] };
    type Request = { path: string; json?: unknown; body?: BodyInit; ifMatch?: number; key?: string };
    const form = () => {
      const data = new FormData();
      data.set("file", new File(["1\nc\nA 1 1 1\n"], "a.xyz"));
      data.set("options", JSON.stringify({ format: "xyz", units: "lj_reduced", cell: [10, 10, 10] }));
      return data;
    };
    // null: the route takes no id that belongs to a project.
    const cases: Record<string, (() => Request) | null> = {
      "GET /capabilities": null,
      "GET /projects": null,
      "POST /projects": () => ({ path: "/projects", json: { name: "copy", edition: "materials", duplicateOf: run.projectId } }),
      "GET /projects/:pid": () => ({ path: p }),
      "PATCH /projects/:pid": () => ({ path: p, ifMatch: 1, json: { name: "x" } }),
      "DELETE /projects/:pid": () => ({ path: p }),
      "POST /projects/:pid/restore": null,
      "GET /projects/:pid/draft": () => ({ path: `${p}/draft` }),
      "PUT /projects/:pid/draft": () => ({ path: `${p}/draft`, ifMatch: 0, json: { structure: null, recipe: null } }),
      "POST /projects/:pid/imports": () => ({ path: `${p}/imports`, body: form() }),
      "POST /projects/:pid/structures": () => ({
        path: `${p}/structures`,
        json: { source: "inline", structure: SOLID, parentId: null },
      }),
      "GET /structures/:rid": () => ({ path: `/structures/${run.structureId}` }),
      "POST /projects/:pid/recipes/validate": () => ({ path: `${p}/recipes/validate`, json: recipe }),
      "POST /projects/:pid/recipes": () => ({ path: `${p}/recipes`, json: recipe }),
      "POST /projects/:pid/jobs": () => ({ path: `${p}/jobs`, key: "flow-job-key", json: { recipeId: run.recipeId } }),
      "GET /jobs": null,
      "GET /attempts/:aid": () => ({ path: a }),
      "POST /attempts/:aid/cancel": () => ({ path: `${a}/cancel` }),
      "POST /attempts/:aid/retry": () => ({ path: `${a}/retry`, key: "flow-retry-key" }),
      "POST /attempts/:aid/resume": () => ({ path: `${a}/resume`, key: "flow-resume-key" }),
      "GET /attempts/:aid/events": () => ({ path: `${a}/events` }),
      "GET /attempts/:aid/live": () => ({ path: `${a}/live` }),
      "GET /attempts/:aid/live-control": () => ({ path: `${a}/live-control` }),
      "PUT /attempts/:aid/live-control": () => ({ path: `${a}/live-control`, json: { paused: false, stepsPerSecond: 0 } }),
      "GET /attempts/:aid/artifacts": () => ({ path: `${a}/artifacts` }),
      "GET /artifacts/:id/data": () => ({ path: `/artifacts/${run.artifacts["a.bin"]}/data` }),
      "POST /comparisons": () => ({ path: "/comparisons", json: { attemptIds: pair, allowModelDifference: false } }),
      "GET /comparisons/:id": () => ({ path: `/comparisons/${comparisonId}` }),
      "POST /studies": () => ({
        path: "/studies",
        key: "flow-study-key",
        json: { projectId: run.projectId, recipeId: run.recipeId, kind: "vacancy", atomId: 1 },
      }),
      "GET /studies/:sid": () => ({ path: `/studies/${studyId}` }),
      "POST /exports": () => ({ path: "/exports", key: "flow-export-key", json: { attemptIds: [run.attemptId] } }),
      "GET /exports/:id": () => ({ path: `/exports/${exportId}` }),
      "GET /exports/:id/download": () => ({ path: `/exports/${exportId}/download` }),
      "GET /preferences": null,
      "PATCH /preferences": null,
      "POST /diagnostics/export": () => ({ path: "/diagnostics/export", json: { attemptIds: [run.attemptId] } }),
      "GET /health/live": null,
      "GET /health/ready": null,
    };
    assert.deepEqual(ROUTES.map((r) => `${r.method} ${r.path}`).sort(), Object.keys(cases).sort());

    const send = async (method: string, r: Request, origin?: string) => {
      const response = await api.request(`/api/v1${r.path}`, {
        method,
        json: r.json,
        body: r.body,
        ifMatch: r.ifMatch,
        key: r.key,
        headers: origin === undefined ? {} : { origin },
      });
      const text = await response.text();
      return { status: response.status, text };
    };

    const before = await rowCounts(world);
    for (const route of ROUTES.filter((r) => r.method !== "GET")) {
      const request = cases[`${route.method} ${route.path}`]?.() ?? {
        path: route.path.replace(":pid", run.projectId).replace(":aid", run.attemptId),
        json: {},
      };
      const answer = await send(route.method, request, "https://evil.example");
      assert.equal(answer.status, 403, `${route.method} ${route.path}`);
    }
    assert.deepEqual(await rowCounts(world), before);

    await world.sql`update app.projects set deleted_at = clock_timestamp(), purge_at = clock_timestamp() + interval '1 day' where id = ${run.projectId}`;
    for (const route of ROUTES) {
      const make = cases[`${route.method} ${route.path}`];
      if (make === null) continue;
      const answer = await send(route.method, make());
      assert.equal(answer.status, 404, `${route.method} ${route.path}: ${answer.text}`);
    }
    assertNoSecrets(world.lines, ["seeded", run.projectId + "/", world.dataDir]);
  } finally {
    await api.stop();
    await world.close();
  }
});

Deno.test("an analyze recipe needs an accepted run", async () => {
  const world = await makeWorld(import.meta.url);
  const api = startApi(world, [structures, recipes]);
  const post = async (path: string, json: unknown) => {
    const response = await api.request(`/api/v1${path}`, { method: "POST", json });
    return { status: response.status, body: await response.json() };
  };
  try {
    const [{ id: pid }] = await world.sql<{ id: string }[]>`
      insert into app.projects (edition, name) values ('materials', 'a') returning id`;
    const structure = await post(`/projects/${pid}/structures`, { source: "inline", structure: SOLID, parentId: null });
    const structureId = structure.body.id;
    const md = await post(`/projects/${pid}/recipes`, { structureId, action: "md", seed: 1, parameters: MD, inputs: [] });
    const run = async (validity: string) => {
      const key = crypto.randomUUID();
      const [{ id: jobId }] = await world.sql<{ id: string }[]>`
        insert into app.jobs (project_id, recipe_id, idempotency_key, request_sha256) values (${pid}, ${md.body.id}, ${key}, ${key}) returning id`;
      const [{ id }] = await world.sql<{ id: string }[]>`
        insert into app.attempts (job_id, attempt_no, state, validity) values (${jobId}, 1, 'succeeded', ${validity}) returning id`;
      await world.sql`insert into app.artifacts (attempt_id, name, kind, sha256, bytes, block_sha256, validity)
        values (${id}, 'manifest.json', 'manifest', ${"a".repeat(64)}, 0, '{}', ${validity})`;
      return id;
    };
    const { sampler: _, ...rest } = MD;
    const analyze = async (attemptId: string) =>
      await post(`/projects/${pid}/recipes`, {
        structureId,
        action: "analyze",
        seed: 1,
        parameters: { ...rest, definition: { kind: "rdf", bins: 10, r_max: 2 } },
        inputs: [{ name: "run", attemptId }],
      });
    const partial = await analyze(await run("partial"));
    assert.equal(partial.status, 422);
    assert.equal(partial.body.issues[0].code, "input_not_accepted");
    assert.equal((await analyze(await run("accepted"))).status, 201);
  } finally {
    await api.stop();
    await world.close();
  }
});

// ---- both processes: Linux only ----

const freePort = () => {
  const listener = Deno.listen({ hostname: "127.0.0.1", port: 0 });
  const { port } = listener.addr as Deno.NetAddr;
  listener.close();
  return port;
};

async function until<T>(what: string, probe: () => Promise<T | null | undefined | false>, ms = 30000): Promise<T> {
  const end = performance.now() + ms;
  while (performance.now() < end) {
    const value = await probe().catch(() => null);
    if (value) return value;
    await new Promise((r) => setTimeout(r, 50));
  }
  throw new Error(`timed out waiting for ${what}`);
}

/** A migrated-by-the-API database with both processes running; the scheduler is started first. */
async function processes(slots: string) {
  const world = await makeWorld(import.meta.url, { migrate: false });
  await Deno.remove(`${world.dataDir}/engines.json`);
  const workDir = await Deno.makeTempDir({ dir: "/work" });
  const port = freePort();
  const env = { BSTUDIO_WORK_DIR: workDir, BSTUDIO_SLOTS: slots };
  const scheduler = world.runScheduler({ env });
  const api = world.runApi(port, env);
  const request = client(port);
  const call = async (path: string, init: Parameters<typeof request>[1] = {}) => {
    const response = await request(`/api/v1${path}`, init);
    return { status: response.status, body: await response.json() };
  };
  await until("both processes", async () => (await call("/health/ready")).body.checks.engine);
  await until("the engines", () => Deno.stat(`${world.dataDir}/engines.json`));
  const submit = async (holdMs: number, key = crypto.randomUUID()) => {
    const seeded = await world.seedProbeRecipe({ holdMs });
    const made = await call(`/projects/${seeded.projectId}/jobs`, { method: "POST", key, json: { recipeId: seeded.recipeId } });
    assert.equal(made.status, 202);
    return made.body.attempt as { id: string; projectId: string };
  };
  const state = async (id: string) => (await call(`/attempts/${id}`)).body.state as string;
  const reach = (id: string, wanted: string) => until(`${id} ${wanted}`, async () => await state(id) === wanted);
  return { world, scheduler, api, request, call, submit, state, reach };
}

Deno.test("import, submit, events, data, export and resume through both processes", async () => {
  const s = await processes("1");
  try {
    const project = await s.call("/projects", { method: "POST", json: { name: "flow", edition: "materials" } });
    const form = new FormData();
    form.set("file", new File(["2\nc\nA 1 1 1\nA 3 1 1\n"], "a.xyz"));
    form.set("options", JSON.stringify({ format: "xyz", units: "lj_reduced", cell: [10, 10, 10] }));
    const preview = await s.call(`/projects/${project.body.id}/imports`, { method: "POST", body: form });
    assert.equal(preview.status, 200);

    const attempt = await s.submit(0);
    const stream = await (await s.request(`/api/v1/attempts/${attempt.id}/events`)).text();
    assert.ok(stream.includes("event: terminal"));
    await s.reach(attempt.id, "succeeded");
    const list = await s.call(`/attempts/${attempt.id}/artifacts`);
    const positions = list.body.artifacts.find((a: { name: string }) => a.name === "positions.bsar");
    const data = await s.request(`/api/v1/artifacts/${positions.id}/data`);
    assert.equal((await data.arrayBuffer()).byteLength, 48);

    const made = await s.call("/exports", { method: "POST", key: "flow-export-1", json: { attemptIds: [attempt.id] } });
    assert.equal(made.status, 202);
    await until("the export", async () => (await s.call(`/exports/${made.body.id}`)).body.state === "succeeded");
    const zip = new Uint8Array(await (await s.request(`/api/v1/exports/${made.body.id}/download`)).arrayBuffer());
    assert.deepEqual(zip.subarray(0, 2), new TextEncoder().encode("PK"));

    // resume_ok
    const held = await s.submit(3000);
    await s.reach(held.id, "running");
    assert.equal((await s.call(`/attempts/${held.id}/cancel`, { method: "POST" })).status, 202);
    await s.reach(held.id, "cancelled");
    const resumed = await s.call(`/attempts/${held.id}/resume`, { method: "POST", key: "flow-resume-1" });
    assert.equal(resumed.status, 202);
    assert.equal(resumed.body.attempt.resumeOf, held.id);
    await s.reach(resumed.body.attempt.id, "succeeded");
  } finally {
    await s.world.close();
  }
});

Deno.test("H1: 20 held runs cancel within the limits", async () => {
  const s = await processes("1");
  try {
    for (let i = 0; i < 20; i++) {
      const attempt = await s.submit(60000);
      await s.reach(attempt.id, "running");
      const started = performance.now();
      assert.equal((await s.call(`/attempts/${attempt.id}/cancel`, { method: "POST" })).status, 202);
      assert.ok(performance.now() - started <= 1000, `cancel ${i} answered late`);
      await s.reach(attempt.id, "cancelled");
      assert.ok(performance.now() - started <= 5000, `cancel ${i} stopped late`);
    }
  } finally {
    await s.world.close();
  }
});

Deno.test("the most live attempts equals the slots", async () => {
  for (const slots of ["1", "2"]) {
    const s = await processes(slots);
    try {
      const attempts = [];
      for (let i = 0; i < 4; i++) attempts.push(await s.submit(1000));
      let most = 0;
      await until("all runs", async () => {
        const [row] = await s.world.sql<{ live: number; done: number }[]>`
          select count(*) filter (where state in ('starting','running','cancelling','finalizing'))::int as live,
                 count(*) filter (where state = 'succeeded')::int as done from app.attempts`;
        most = Math.max(most, row.live);
        return row.done === attempts.length;
      });
      assert.equal(most, Number(slots));
    } finally {
      await s.world.close();
    }
  }
});

Deno.test("100 purge-against-restore-and-retry races leave a whole project or none", async () => {
  const world = await makeWorld(import.meta.url);
  const api = startApi(world, [projects, jobs]);
  try {
    for (let i = 0; i < 100; i++) {
      const run = await world.seedResult([], { state: "failed" });
      await world.sql`update app.projects set deleted_at = clock_timestamp(), purge_at = clock_timestamp() + interval '20 milliseconds' where id = ${run.projectId}`;
      await new Promise((r) => setTimeout(r, i % 40));
      const post = async (path: string, key?: string) => {
        const response = await api.request(`/api/v1${path}`, { method: "POST", key });
        await response.body?.cancel();
        return response.status;
      };
      const [restored] = await Promise.all([
        post(`/projects/${run.projectId}/restore`),
        purgeOne(world.sql, world.log),
        post(`/attempts/${run.attemptId}/retry`, `race-${i}-retry`),
      ]);
      const [row] = await world.sql<{ projects: number; structures: number; recipes: number; jobs: number }[]>`
        select (select count(*)::int from app.projects where id = ${run.projectId}) as projects,
               (select count(*)::int from app.structure_revisions where project_id = ${run.projectId}) as structures,
               (select count(*)::int from app.recipe_revisions where project_id = ${run.projectId}) as recipes,
               (select count(*)::int from app.jobs where project_id = ${run.projectId}) as jobs`;
      const whole = row.projects;
      assert.deepEqual(row, { projects: whole, structures: whole, recipes: whole, jobs: whole }, `race ${i}`);
      if (restored === 200) assert.equal(whole, 1, `race ${i}: restored, then purged`);
    }
  } finally {
    await api.stop();
    await world.close();
  }
});

Deno.test("both processes exit non-zero on bad configuration", async () => {
  const world = await makeWorld(import.meta.url);
  try {
    for (const script of [world.runScheduler({ env: { BSTUDIO_SLOTS: "3" } }), world.runApi(freePort(), { LOG_LEVEL: "loud" })]) {
      assert.notEqual((await script.status).code, 0);
    }
  } finally {
    await world.close();
  }
});
