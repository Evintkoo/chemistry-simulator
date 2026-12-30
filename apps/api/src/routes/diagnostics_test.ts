import assert from "node:assert/strict";
import { startApi } from "../../../../tests/backend/helpers/api.ts";
import { makeWorld } from "../../../../tests/backend/helpers/world.ts";
import { diagnostics } from "./diagnostics.ts";

Deno.test("two attempts give two entries with exactly the listed fields", async () => {
  const world = await makeWorld(import.meta.url);
  const api = startApi(world, [diagnostics]);
  try {
    const a = await world.seedResult([]);
    const b = await world.seedResult([], { state: "failed" });
    await world.sql`update app.projects set name = 'MARKER-NAME'`;
    const ask = (attemptIds: string[]) =>
      api.request("/api/v1/diagnostics/export", { method: "POST", json: { attemptIds } });

    const response = await ask([a.attemptId, b.attemptId]);
    assert.equal(response.status, 200);
    const text = await response.text();
    assert.ok(!text.includes("MARKER") && !text.includes("positions"));
    const bundle = JSON.parse(text);
    assert.deepEqual(Object.keys(bundle).sort(), ["attempts", "generatedAt", "version"]);
    assert.equal(bundle.attempts.length, 2);
    for (const entry of bundle.attempts) {
      assert.deepEqual(Object.keys(entry).sort(), ["engineVersion", "errorCode", "id", "state", "wallMs", "workerDigest"]);
    }
    assert.deepEqual(bundle.attempts.map((e: { state: string }) => e.state), ["succeeded", "failed"]);

    await world.sql`update app.projects set deleted_at = clock_timestamp(), purge_at = clock_timestamp() where id = ${b.projectId}`;
    const hidden = await ask([a.attemptId, b.attemptId]);
    assert.equal(hidden.status, 404);
    await hidden.body?.cancel();
  } finally {
    await api.stop();
    await world.close();
  }
});

Deno.test("an id that is no id names nothing, and a run that never started has empty engine fields", async () => {
  const world = await makeWorld(import.meta.url);
  const api = startApi(world, [diagnostics]);
  const ask = async (attemptIds: string[]) => {
    const response = await api.request("/api/v1/diagnostics/export", { method: "POST", json: { attemptIds } });
    return { status: response.status, body: await response.json() };
  };
  try {
    assert.equal((await ask(["not-an-id"])).status, 404);
    const run = await world.seedResult([], { state: "queued" });
    await world.sql`update app.attempts set engine_version = null, worker_digest = null`;
    const [entry] = (await ask([run.attemptId])).body.attempts;
    assert.deepEqual([entry.engineVersion, entry.workerDigest, entry.wallMs], ["", "", 5]);
  } finally {
    await api.stop();
    await world.close();
  }
});
