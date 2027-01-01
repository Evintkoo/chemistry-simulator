import assert from "node:assert/strict";
import { acquireLock, watchLock } from "./lock.ts";
import { assertEvent } from "../../../tests/backend/helpers/logs.ts";
import { makeWorld } from "../../../tests/backend/helpers/world.ts";
import { connect } from "@bstudio/server-kit";

Deno.test("only one holder of the scheduler lock", async () => {
  const world = await makeWorld(import.meta.url);
  try {
    const first = await acquireLock(world.sql);
    assert.ok(first);
    assert.equal(await acquireLock(world.sql), null);
    first.release();
  } finally {
    await world.close();
  }
});

Deno.test("killing the lock backend is reported as scheduler_lock_lost within 3 s", async () => {
  const world = await makeWorld(import.meta.url);
  try {
    const lock = await acquireLock(world.sql);
    assert.ok(lock);
    const [{ pid }] = await lock<{ pid: number }[]>`select pg_backend_pid() as pid`;
    let lost = () => {};
    const reported = new Promise<void>((done) => lost = done);
    const stop = watchLock(lock, world.log, lost);
    const [{ killed }] = await world.sql<{ killed: boolean }[]>`select pg_terminate_backend(${pid}) as killed`;
    assert.equal(killed, true);
    let timer: ReturnType<typeof setTimeout> | undefined;
    await Promise.race([
      reported,
      new Promise((_, fail) => timer = setTimeout(() => fail(new Error("not reported")), 3000)),
    ]);
    clearTimeout(timer);
    stop();
    assertEvent(world.lines, "scheduler_lock_lost");
  } finally {
    await world.close();
  }
});

/** A TCP door to Postgres that can stop letting bytes through, and hang up. */
function door(url: URL) {
  const listener = Deno.listen({ hostname: "127.0.0.1", port: 0 });
  const open: Deno.Conn[] = [];
  let gate = Promise.resolve();
  let lift = () => {};
  const pump = async (from: Deno.Conn, to: Deno.Conn, held: boolean) => {
    const buffer = new Uint8Array(65536);
    try {
      for (let n = await from.read(buffer); n !== null; n = await from.read(buffer)) {
        if (held) await gate;
        for (let done = 0; done < n;) done += await to.write(buffer.subarray(done, n));
      }
    } catch {
      // one side hung up
    }
  };
  const serving = (async () => {
    for await (const client of listener) {
      const server = await Deno.connect({ hostname: url.hostname, port: Number(url.port || 5432) });
      open.push(client, server);
      pump(client, server, true);
      pump(server, client, false);
    }
  })();
  const through = new URL(url);
  through.hostname = "127.0.0.1";
  through.port = String(listener.addr.port);
  const hangUp = () => {
    for (const conn of open.splice(0)) {
      try {
        conn.close();
      } catch {
        // already closed
      }
    }
  };
  return {
    url: through.toString(),
    hold: () => void (gate = new Promise((resolve) => lift = resolve)),
    release: () => lift(),
    hangUp,
    async close() {
      hangUp();
      listener.close();
      await serving;
    },
  };
}

const pause = (ms: number) => new Promise((done) => setTimeout(done, ms));

Deno.test("a question answered, or lost, after the watch was stopped changes nothing", async () => {
  const world = await makeWorld(import.meta.url);
  try {
    for (const end of ["answered", "lost"] as const) {
      const proxy = await door(new URL(world.config.databaseUrl));
      const sql = connect(proxy.url, { max: 1 });
      const lock = await acquireLock(sql);
      assert.ok(lock);
      let lost = 0;
      proxy.hold();
      const stop = watchLock(lock, world.log, () => lost++, 1);
      await pause(100); // the question is on its way
      stop();
      if (end === "answered") proxy.release();
      else proxy.hangUp();
      await pause(200);
      assert.equal(lost, 0, end);
      proxy.release();
      await sql.end({ timeout: 0 });
      await proxy.close();
    }
  } finally {
    await world.close();
  }
});

/** The lock connection's last statement, as the server saw it. */
const lastQuery = async (world: Awaited<ReturnType<typeof makeWorld>>, pid: number) =>
  (await world.sql<{ query: string }[]>`select query from pg_stat_activity where pid = ${pid}`)[0].query;

Deno.test("the lock is asked again and again, and not at all once the watch is stopped", async () => {
  const world = await makeWorld(import.meta.url);
  try {
    const lock = await acquireLock(world.sql);
    assert.ok(lock);
    const [{ pid }] = await lock<{ pid: number }[]>`select pg_backend_pid() as pid`;

    watchLock(lock, world.log, () => {}, 200)(); // stopped before the first question
    await pause(500);
    assert.match(await lastQuery(world, pid), /pg_backend_pid/);

    let lost = 0;
    const stop = watchLock(lock, world.log, () => lost++, 20);
    await pause(300); // several questions have been answered
    await world.sql`select pg_terminate_backend(${pid})`;
    for (let i = 0; i < 300 && lost === 0; i++) await pause(10);
    stop();
    assert.equal(lost, 1);
  } finally {
    await world.close();
  }
});
