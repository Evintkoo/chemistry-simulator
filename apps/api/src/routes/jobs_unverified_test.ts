// A reference check that failed for the running engine stops every new run, also of a recipe built before.
import assert from "node:assert/strict";
import { startApi } from "../../../../tests/backend/helpers/api.ts";
import { makeWorld } from "../../../../tests/backend/helpers/world.ts";
import { jobs } from "./jobs.ts";

Deno.test("a failed reference check refuses submit and retry", async () => {
  const world = await makeWorld(import.meta.url);
  const api = startApi(world, [jobs]);
  const call = async (path: string, key: string, json?: unknown) => {
    const response = await api.request(`/api/v1${path}`, { method: "POST", key, json });
    return { status: response.status, body: await response.json() };
  };
  const verified = (status: string, engine: string) =>
    world.sql`insert into app.verifications values ('g', 'd', ${engine}, ${engine}, 1e-8, 1, ${status}, 'c')`;
  try {
    const seeded = await world.seedProbeRecipe();
    const old = await world.seedResult([], { state: "failed" });
    const submit = (key: string) => call(`/projects/${seeded.projectId}/jobs`, key, { recipeId: seeded.recipeId });

    // Another build's failure blocks nothing.
    await verified("fail", "sha256:other");
    const first = await submit("before-one");
    assert.equal(first.status, 202);

    await verified("fail", world.engines[0].digest);
    for (const reply of [await submit("after-one-"), await call(`/attempts/${old.attemptId}/retry`, "retry-after")]) {
      assert.deepEqual([reply.status, reply.body.code], [422, "unsupported"]);
    }
    // A request already accepted is still answered with its job.
    assert.equal((await submit("before-one")).body.jobId, first.body.jobId);

    await world.sql`delete from app.verifications`;
    assert.equal((await submit("after-one-")).status, 202);
  } finally {
    await api.stop();
    await world.close();
  }
});
