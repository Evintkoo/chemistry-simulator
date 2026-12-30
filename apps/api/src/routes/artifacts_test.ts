import assert from "node:assert/strict";
import { objectPath } from "@bstudio/server-kit";
import { startApi } from "../../../../tests/backend/helpers/api.ts";
import { writeBsar } from "../../../../tests/backend/helpers/bsar.ts";
import { assertEvent } from "../../../../tests/backend/helpers/logs.ts";
import { makeWorld } from "../../../../tests/backend/helpers/world.ts";
import { artifacts } from "./artifacts.ts";
import { health } from "./health.ts";

Deno.test("verified range reads", async () => {
  const world = await makeWorld(import.meta.url);
  const api = startApi(world, [artifacts, health]);
  try {
    // 1,048,577 rows of one f64: 8 MiB and one row.
    const rows = 1048577;
    const values = Float64Array.from({ length: rows }, (_, i) => i);
    const file = writeBsar("energy", "f64", [rows, 1], "epsilon", values);
    const offset = file.length - rows * 8;
    const run = await world.seedResult([{ name: "energy.bsar", bytes: file }]);
    const id = run.artifacts["energy.bsar"];
    const data = async (query: string) => {
      const response = await api.request(`/api/v1/artifacts/${id}/data${query}`);
      return { response, bytes: new Uint8Array(await response.arrayBuffer()) };
    };
    for (const [from, count] of [[0, 1], [rows - 2, 2], [524000, 600]]) {
      const { response, bytes } = await data(`?offset=${from}&count=${count}`);
      assert.equal(response.status, 200);
      assert.deepEqual(bytes, file.subarray(offset + from * 8, offset + (from + count) * 8));
      assert.equal(response.headers.get("x-bsim-dtype"), "f64");
      assert.equal(response.headers.get("x-bsim-shape"), `${count},1`);
      assert.equal(response.headers.get("x-bsim-offset"), String(from));
    }
    assert.equal((await data("?offset=0&count=1048576")).bytes.length, 8388608);
    assert.equal((await data("?offset=0&count=1048577")).response.status, 413);
    assert.equal((await data(`?offset=${rows}&count=1`)).response.status, 400);
    assert.equal((await data("?offset=-1")).response.status, 400);

    const list = await (await api.request(`/api/v1/attempts/${run.attemptId}/artifacts`)).json();
    assert.equal(list.manifest, null);
    assert.equal(list.config.edition, "probe");
    assert.deepEqual(list.artifacts[0].shape, [rows, 1]);

    // F1: one flipped byte.
    const [{ sha256 }] = await world.sql<{ sha256: string }[]>`select sha256 from app.artifacts where id = ${id}`;
    const stored = await Deno.readFile(objectPath(world.dataDir, sha256));
    stored[offset + 3] ^= 1;
    await Deno.writeFile(objectPath(world.dataDir, sha256), stored);
    const bad = await data("?offset=0&count=1");
    assert.equal(bad.response.status, 500);
    assert.equal(JSON.parse(new TextDecoder().decode(bad.bytes)).code, "integrity");
    assertEvent(world.lines, "artifact_integrity_failed", { expected: sha256.slice(0, 12) });
    assert.equal((await (await api.request("/api/v1/health/ready")).json()).integrityErrors, 1);

    await world.sql`update app.projects set deleted_at = clock_timestamp(), purge_at = clock_timestamp()`;
    assert.equal((await data("?count=1")).response.status, 404);
  } finally {
    await api.stop();
    await world.close();
  }
});

Deno.test("a plain file is read in bytes, a manifest is decoded, an unknown attempt is not found", async () => {
  const world = await makeWorld(import.meta.url);
  const api = startApi(world, [artifacts]);
  try {
    const manifest = new TextEncoder().encode('{"summary":{}}');
    const log = new TextEncoder().encode("0123456789");
    const run = await world.seedResult([{ name: "manifest.json", bytes: manifest }, { name: "run.log", bytes: log }]);
    const list = await (await api.request(`/api/v1/attempts/${run.attemptId}/artifacts`)).json();
    assert.deepEqual(list.manifest, { summary: {} });
    assert.equal(list.artifacts[1].shape, null);
    const got = await api.request(`/api/v1/artifacts/${run.artifacts["run.log"]}/data?offset=7`);
    assert.equal(await got.text(), "789");
    assert.equal(got.headers.get("x-bsim-dtype"), "");
    assert.equal(got.headers.get("x-bsim-shape"), "3");
    for (const path of [`/attempts/${crypto.randomUUID()}/artifacts`, `/artifacts/${crypto.randomUUID()}/data`]) {
      const missing = await api.request(`/api/v1${path}`);
      assert.equal(missing.status, 404, path);
      await missing.body?.cancel();
    }
  } finally {
    await api.stop();
    await world.close();
  }
});
