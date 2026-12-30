// T_API: metadata routes with one run active and 1,000 stored attempts. Linux only (real scheduler);
// left out of coverage runs, whose counting makes time limits meaningless.
import assert from "node:assert/strict";
import { client } from "./helpers/client.ts";
import { makeWorld } from "./helpers/world.ts";

const freePort = () => {
  const listener = Deno.listen({ hostname: "127.0.0.1", port: 0 });
  const { port } = listener.addr as Deno.NetAddr;
  listener.close();
  return port;
};

Deno.test("p95 of every metadata route is at most 300 ms", async () => {
  const world = await makeWorld(import.meta.url);
  try {
    const run = await world.seedResult([{ name: "a.bin", bytes: new Uint8Array([1]) }]);
    await world.sql`
      insert into app.jobs (project_id, recipe_id, idempotency_key, request_sha256)
      select ${run.projectId}, ${run.recipeId}, 'load-job-' || n, 'r' from generate_series(1, 999) n`;
    await world.sql`
      insert into app.attempts (job_id, attempt_no, state, seq, validity)
      select id, 1, 'succeeded', 1, 'accepted' from app.jobs where idempotency_key like 'load-job-%'`;

    const env = { BSTUDIO_WORK_DIR: await Deno.makeTempDir({ dir: "/work" }) };
    const port = freePort();
    world.runScheduler({ env });
    world.runApi(port, env);
    const request = client(port);
    const wait = async (ready: () => Promise<boolean>) => {
      const end = performance.now() + 30000;
      while (!await ready().catch(() => false)) {
        assert.ok(performance.now() < end, "not ready");
        await new Promise((r) => setTimeout(r, 100));
      }
    };
    await wait(async () => (await (await request("/api/v1/health/ready")).json()).checks.engine);

    const held = await world.seedProbeRecipe({ holdMs: 600000 });
    const made = await request(`/api/v1/projects/${held.projectId}/jobs`, {
      method: "POST",
      key: "load-held-run",
      json: { recipeId: held.recipeId },
    });
    const { attempt } = await made.json();
    await wait(async () => (await (await request(`/api/v1/attempts/${attempt.id}`)).json()).state === "running");

    const routes = [
      "/capabilities",
      "/projects",
      `/projects/${run.projectId}`,
      `/projects/${run.projectId}/draft`,
      `/structures/${run.structureId}`,
      "/jobs",
      `/attempts/${run.attemptId}`,
      `/attempts/${run.attemptId}/artifacts`,
      "/preferences",
      "/health/ready",
    ];
    for (const route of routes) {
      const times: number[] = [];
      for (let i = 0; i < 200; i++) {
        const started = performance.now();
        const response = await request(`/api/v1${route}`);
        await response.arrayBuffer();
        times.push(performance.now() - started);
        assert.equal(response.status, 200, route);
      }
      times.sort((a, b) => a - b);
      assert.ok(times[189] <= 300, `${route}: p95 ${times[189].toFixed(1)} ms`);
    }
  } finally {
    await world.close();
  }
});
