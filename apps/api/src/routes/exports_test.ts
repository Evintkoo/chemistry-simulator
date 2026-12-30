import assert from "node:assert/strict";
import { lockStoreShared, objectPath, placeFile } from "@bstudio/server-kit";
import { startApi } from "../../../../tests/backend/helpers/api.ts";
import { writeBsar } from "../../../../tests/backend/helpers/bsar.ts";
import { makeWorld } from "../../../../tests/backend/helpers/world.ts";
import { exports } from "./exports.ts";

Deno.test("export requests and downloads", async () => {
  const world = await makeWorld(import.meta.url);
  const api = startApi(world, [exports]);
  const call = async (path: string, init: Parameters<typeof api.request>[1] = {}) => {
    const response = await api.request(`/api/v1${path}`, init);
    return { status: response.status, body: await response.json() };
  };
  const ask = (attemptIds: string[], key: string) => call("/exports", { method: "POST", key, json: { attemptIds } });
  const rows = async () => (await world.sql<{ n: number }[]>`select count(*)::int as n from app.exports`)[0].n;
  try {
    const file = writeBsar("positions", "f64", [1, 2, 3], "sigma", [0, 0, 0, 1.5, 0, 0]);
    const run = await world.seedResult([{ name: "positions.bsar", bytes: file }]);
    const made = await ask([run.attemptId], "export-key-1");
    assert.equal(made.status, 202);
    assert.equal(made.body.state, "queued");
    assert.equal((await ask([run.attemptId], "export-key-1")).body.id, made.body.id);
    assert.equal(await rows(), 1);
    const other = await world.seedResult([]);
    assert.equal((await ask([other.attemptId], "export-key-1")).status, 409);
    const running = await world.seedResult([], { state: "running" });
    assert.equal((await ask([running.attemptId], "export-key-2")).status, 409);

    await world.sql`update app.artifacts set bytes = 3000000000`;
    assert.equal((await ask([run.attemptId], "export-key-3")).status, 413);
    assert.equal(await rows(), 1);

    const download = () => api.request(`/api/v1/exports/${made.body.id}/download`);
    assert.equal((await download().then(async (r) => (await r.body?.cancel(), r.status))), 404);
    const zip = new TextEncoder().encode("zip bytes");
    const placed = await world.sql.begin(async (tx) => {
      await lockStoreShared(tx);
      return await placeFile(tx, world.dataDir, new Blob([zip]).stream());
    }) as Awaited<ReturnType<typeof placeFile>>;
    assert.ok(placed.ok);
    await world.sql`update app.exports set state = 'succeeded', sha256 = ${placed.value.sha256}, bytes = ${zip.length},
      expires_at = clock_timestamp() + interval '1 hour' where id = ${made.body.id}`;
    const got = await download();
    assert.equal(got.status, 200);
    assert.equal(got.headers.get("content-type"), "application/zip");
    assert.deepEqual(new Uint8Array(await got.arrayBuffer()), zip);

    const status = async () => {
      const response = await download();
      await response.body?.cancel();
      return response.status;
    };
    await Deno.writeFile(objectPath(world.dataDir, placed.value.sha256), new TextEncoder().encode("zip byteZ"));
    assert.equal(await status(), 500);
    await world.sql`update app.exports set expires_at = clock_timestamp() - interval '1 second'`;
    assert.equal(await status(), 404);
    await world.sql`update app.projects set deleted_at = clock_timestamp(), purge_at = clock_timestamp()`;
    assert.equal((await call(`/exports/${made.body.id}`)).status, 404);
  } finally {
    await api.stop();
    await world.close();
  }
});
