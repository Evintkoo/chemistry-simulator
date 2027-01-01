import assert from "node:assert/strict";
import { connect } from "@bstudio/server-kit";
import { type Api, startApi } from "../../../../tests/backend/helpers/api.ts";
import { makeWorld } from "../../../../tests/backend/helpers/world.ts";
import { health } from "./health.ts";

async function ready(api: Api) {
  const response = await api.request("/api/v1/health/ready");
  return { status: response.status, body: await response.json() };
}

Deno.test("healthy, then each failing check", async () => {
  const world = await makeWorld(import.meta.url);
  const api = startApi(world, [health]);
  try {
    const healthy = await ready(api);
    assert.equal(healthy.status, 200);
    assert.deepEqual(healthy.body.checks, { database: true, migrations: true, store: true, engine: false, disk: true });
    assert.equal(healthy.body.integrityErrors, 0);
    assert.ok(healthy.body.diskFreeBytes >= 2 * 1024 ** 3);
    // The app's own heartbeat also says whether the engine is there; the container probe asks the database nothing.
    const beat = async (path = "/api/v1/health/live") => await (await api.request(path)).json();
    const alive = { status: "ok", checks: {}, diskFreeBytes: 0, integrityErrors: 0 };
    assert.deepEqual(await beat(), { ...alive, checks: { engine: false } });
    assert.deepEqual(await beat("/health/live"), alive);

    // The engine check is lock (42001,1) of this database only.
    const holder = await world.sql.reserve();
    await holder`select pg_advisory_lock(42001, 2)`;
    assert.equal((await ready(api)).body.checks.engine, false);
    const other = connect(Deno.env.get("DATABASE_URL")!, { max: 1 });
    await other`select pg_advisory_lock(42001, 1)`;
    assert.equal((await ready(api)).body.checks.engine, false);
    await other.end();
    await holder`select pg_advisory_lock(42001, 1)`;
    assert.equal((await ready(api)).body.checks.engine, true);
    assert.equal((await beat()).checks.engine, true);
    await holder`select pg_advisory_unlock_all()`;
    holder.release();

    const missing = startApi(world, [health], { migrationsDir: await withExtraMigration(world.root) });
    const unmigrated = await ready(missing);
    assert.equal(unmigrated.status, 503);
    assert.equal(unmigrated.body.checks.migrations, false);
    await missing.stop();

    const file = `${world.root}/not-a-directory`;
    await Deno.writeTextFile(file, "");
    const unwritable = startApi({ ...world, config: { ...world.config, dataDir: file } }, [health]);
    const noStore = await ready(unwritable);
    assert.equal(noStore.status, 503);
    assert.equal(noStore.body.checks.store, false);
    await unwritable.stop();

    const dead = connect("postgres://nobody@127.0.0.1:1/none", { max: 1 });
    const offline = startApi(world, [health], { sql: dead });
    const noDatabase = await ready(offline);
    assert.equal(noDatabase.status, 503);
    assert.equal(noDatabase.body.checks.database, false);
    await offline.stop();
    await dead.end();
  } finally {
    await api.stop();
    await world.close();
  }
});

/** A migrations directory with one file the database has never applied. */
async function withExtraMigration(root: string): Promise<string> {
  const dir = `${root}/migrations`;
  await Deno.mkdir(dir);
  await Deno.writeTextFile(`${dir}/9999_new.sql`, "select 1;");
  return dir;
}

// Linux only: /small is the 1 MiB tmpfs of the backend test image.
Deno.test("a nearly full disk is ready but reports disk: false", async () => {
  const world = await makeWorld(import.meta.url);
  const api = startApi({ ...world, config: { ...world.config, dataDir: "/small" } }, [health]);
  try {
    const answer = await ready(api);
    assert.equal(answer.status, 200);
    assert.equal(answer.body.checks.disk, false);
  } finally {
    await api.stop();
    await world.close();
  }
});

Deno.test("the heartbeat stays alive when the database does not answer, and then says nothing about the engine", async () => {
  const world = await makeWorld(import.meta.url);
  const api = startApi(world, [health]);
  try {
    await world.sql.end();
    const response = await api.request("/api/v1/health/live");
    assert.equal(response.status, 200);
    assert.deepEqual((await response.json()).checks, {});
  } finally {
    await api.stop();
    await world.close();
  }
});
