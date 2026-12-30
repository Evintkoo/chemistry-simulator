import assert from "node:assert/strict";
import { acquireLock, watchLock } from "./lock.ts";
import { assertEvent } from "../../../tests/backend/helpers/logs.ts";
import { makeWorld } from "../../../tests/backend/helpers/world.ts";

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
