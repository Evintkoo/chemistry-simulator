import assert from "node:assert/strict";
import { lockStoreShared, placeFile, type Sql } from "@bstudio/server-kit";
import { startApi } from "../../../tests/backend/helpers/api.ts";
import { makeWorld } from "../../../tests/backend/helpers/world.ts";
import { capabilityRoutes, diskFreeBytes, loadReferences, parseDf, readEngines } from "./capabilities.ts";

Deno.test("parseDf reads the available column", () => {
  const df = "Filesystem 1024-blocks Used Available Capacity Mounted on\n/dev/disk3s5 482797652 388000000 12345 97% /System Volumes\n";
  assert.equal(parseDf(df), 12345 * 1024);
  assert.throws(() => parseDf("nothing"));
});

const row = (gate: string, inputSha256: string) => ({
  gate,
  datasetVersion: "1",
  measured: 1e-9,
  tolerance: 1e-8,
  status: "pass",
  inputSha256,
  engineDigest: "sha256:aa",
  citation: "c",
});

const gates = async (sql: Sql) =>
  (await sql<{ input_sha256: string }[]>`select input_sha256 from app.verifications order by 1`).map((r) => r.input_sha256);

Deno.test("references are replaced as a whole", async () => {
  const world = await makeWorld(import.meta.url);
  const file = `${world.root}/references.json`;
  try {
    await Deno.writeTextFile(file, JSON.stringify([row("g", "a"), row("g", "b")]));
    await loadReferences(world.sql, file);
    assert.deepEqual(await gates(world.sql), ["a", "b"]);

    await Deno.writeTextFile(file, JSON.stringify([row("g", "c"), row("g", "c")]));
    await assert.rejects(loadReferences(world.sql, file), {
      message: "duplicate reference row: gate g, dataset 1, input c, engine sha256:aa",
    });
    assert.deepEqual(await gates(world.sql), ["a", "b"]);
    await Deno.writeTextFile(file, JSON.stringify([{ gate: "g" }]));
    await assert.rejects(loadReferences(world.sql, file), /invalid references file/);

    await Deno.writeTextFile(file, JSON.stringify([row("g", "a")]));
    await loadReferences(world.sql, file);
    assert.deepEqual(await gates(world.sql), ["a"]);
    await loadReferences(world.sql, `${world.root}/absent.json`);
    assert.deepEqual(await gates(world.sql), []);
  } finally {
    await world.close();
  }
});

Deno.test("capabilities come from engines.json and the database", async () => {
  const world = await makeWorld(import.meta.url);
  const api = startApi(world, [capabilityRoutes]);
  const read = async () => await (await api.request("/api/v1/capabilities")).json();
  try {
    await Deno.remove(`${world.dataDir}/engines.json`);
    assert.deepEqual((await read()).editions, []);

    await world.writeEngines(world.engines, 3000, 2);
    await world.seedResult([], { state: "queued" });
    await world.seedResult([], { state: "queued" });
    await world.seedResult([], { state: "running" });
    const before = await read();
    assert.deepEqual(before.editions.map((e: { actions: string[] }) => e.actions), [["md", "mc", "relax", "analyze"], ["scf", "field"]]);
    assert.equal(before.editions[0].basisSets.length, 0);
    assert.deepEqual(before.editions[1].basisSets.map((b: { name: string }) => b.name).sort(), ["6-31g", "sto-3g"]);
    assert.equal(before.editions[0].workerDigest, world.engines[0].digest);
    assert.equal(before.limits.defaultMemoryMib, 1500);
    assert.deepEqual(before.queue, { running: 1, queued: 2, slots: 2, maxQueued: 64 });
    assert.equal(before.retentionDays, 30);

    await world.sql.begin(async (tx) => {
      await lockStoreShared(tx);
      await placeFile(tx, world.dataDir, new Blob([new Uint8Array(4 * 1024 * 1024)]).stream());
    });
    assert.ok((await read()).storage.usedBytes >= before.storage.usedBytes + 4 * 1024 * 1024);

    await world.sql`insert into app.verifications values ('g', '1', 'a', 'sha256:old', 1e-8, 2e-9, 'pass', 'c')`;
    const [reference] = (await read()).references;
    assert.equal(reference.status, "not_run");
    assert.equal(reference.measured, null);
  } finally {
    await api.stop();
    await world.close();
  }
});

Deno.test("a current engine shows what was measured; unreadable files are errors", async () => {
  const world = await makeWorld(import.meta.url);
  const api = startApi(world, [capabilityRoutes]);
  try {
    await world.sql`insert into app.verifications values ('g', '1', 'a', ${world.engines[0].digest}, 1e-8, 2e-9, 'pass', 'c')`;
    const [reference] = (await (await api.request("/api/v1/capabilities")).json()).references;
    assert.deepEqual([reference.status, reference.measured], ["pass", 2e-9]);

    const file = `${world.root}/references.json`;
    await Deno.writeTextFile(file, "[1]");
    await assert.rejects(loadReferences(world.sql, file), /invalid references file/);
    await assert.rejects(loadReferences(world.sql, world.root), (e: Error) => !(e instanceof Deno.errors.NotFound));
    await assert.rejects(readEngines(file), (e: Error) => !(e instanceof Deno.errors.NotFound));
  } finally {
    await api.stop();
    await world.close();
  }
});

Deno.test("a df that says nothing is an error, not a free disk of zero", async () => {
  await assert.rejects(diskFreeBytes("/nowhere/at/all"), /df failed/);
});
