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

Deno.test("one key makes one export, and a file that is gone is reported", async () => {
  const world = await makeWorld(import.meta.url);
  const api = startApi(world, [exports]);
  const call = async (path: string, init: Parameters<typeof api.request>[1] = {}) => {
    const response = await api.request(`/api/v1${path}`, init);
    return { status: response.status, body: await response.json() };
  };
  const ask = (attemptIds: string[], key: string) => call("/exports", { method: "POST", key, json: { attemptIds } });
  try {
    // The structure of the second run came from an uploaded file.
    const first = await world.seedResult([{ name: "a.log", bytes: new TextEncoder().encode("a") }]);
    const original = await world.sql.begin(async (tx) => {
      await lockStoreShared(tx);
      return await placeFile(tx, world.dataDir, ReadableStream.from([new TextEncoder().encode("2\n")]));
    }) as Awaited<ReturnType<typeof placeFile>>;
    assert.ok(original.ok);
    await world.sql`alter table app.structure_revisions disable trigger structure_guard`;
    await world.sql`update app.structure_revisions set original_sha256 = ${original.value.sha256}`;

    const same = await Promise.all(Array.from({ length: 8 }, () => ask([first.attemptId], "export-same-key")));
    assert.deepEqual([...new Set(same.map((r) => r.status))], [202]);
    assert.equal(new Set(same.map((r) => r.body.id)).size, 1);
    const other = await world.seedResult([]);
    const clash = await Promise.all([
      ask([first.attemptId], "export-clash-key"),
      ask([other.attemptId], "export-clash-key"),
    ]);
    assert.deepEqual(clash.map((r) => r.status).sort(), [202, 409]);

    // Another request's insert of the same key is still open: this one waits for it, then reads what it wrote.
    const [mine] = await world.sql<{ request_sha256: string }[]>`
      select request_sha256 from app.exports where idempotency_key = 'export-same-key'`;
    for (const [key, sha256, status] of [["export-held-1", mine.request_sha256, 202], ["export-held-2", "x", 409]] as const) {
      let commit = () => {};
      const held = new Promise<void>((resolve) => commit = resolve);
      let inserted = () => {};
      const started = new Promise<void>((resolve) => inserted = resolve);
      const writer = world.sql.begin(async (tx) => {
        await tx`insert into app.exports (attempt_ids, idempotency_key, request_sha256)
          values (${[first.attemptId]}::uuid[], ${key}, ${sha256})`;
        inserted();
        await held;
      });
      await started;
      const waiting = ask([first.attemptId], key);
      for (;;) {
        const [{ n }] = await world.sql<{ n: number }[]>`
          select count(*)::int as n from pg_stat_activity where datname = current_database() and wait_event_type = 'Lock'`;
        if (n > 0) break;
        await new Promise((r) => setTimeout(r, 10));
      }
      commit();
      await writer;
      assert.equal((await waiting).status, status, key);
    }

    const id = same[0].body.id;
    await world.sql`update app.exports set state = 'succeeded', sha256 = ${"a".repeat(64)}, bytes = 1,
      expires_at = clock_timestamp() + interval '1 hour' where id = ${id}`;
    assert.match((await call(`/exports/${id}`)).body.expiresAt, /^\d{4}-/);
    assert.equal((await call(`/exports/${id}/download`)).body.code, "integrity");
    // A folder where the file should be cannot be read at all: that is not reported as damage.
    await Deno.mkdir(objectPath(world.dataDir, "a".repeat(64)), { recursive: true });
    assert.equal((await call(`/exports/${id}/download`)).body.code, "unavailable");
  } finally {
    await api.stop();
    await world.close();
  }
});
