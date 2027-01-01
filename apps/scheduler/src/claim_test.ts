import assert from "node:assert/strict";
import { cancelAttempt, type Engine } from "@bstudio/server-kit";
import { claim, freeMib, recover, start } from "./claim.ts";
import { acquireLock, type LockConn } from "./lock.ts";
import { assertEvent } from "../../../tests/backend/helpers/logs.ts";
import { makeWorld, type World } from "../../../tests/backend/helpers/world.ts";
import { attemptRow, seedAttempt } from "./testdata/output.ts";

async function withLock(run: (world: World, lock: LockConn) => Promise<void>): Promise<void> {
  const world = await makeWorld(import.meta.url);
  const lock = await acquireLock(world.sql);
  assert.ok(lock);
  try {
    await run(world, lock);
  } finally {
    lock.release();
    await world.close();
  }
}

async function queue(world: World, o: { memoryBudgetMib?: number; edition?: "materials" | "quantum" } = {}) {
  const seeded = await world.seedProbeRecipe(o);
  const key = crypto.randomUUID();
  const [{ id: jobId }] = await world.sql<{ id: string }[]>`
    insert into app.jobs (project_id, recipe_id, idempotency_key, request_sha256)
    values (${seeded.projectId}, ${seeded.recipeId}, ${key}, ${key}) returning id`;
  const [{ id }] = await world.sql<{ id: string }[]>`
    insert into app.attempts (job_id, attempt_no, seq) values (${jobId}, 1, 0) returning id`;
  return { id, jobId, ...seeded };
}

Deno.test("freeMib subtracts the live budgets and never goes below zero", () => {
  const table: [number, number[], number][] = [[3584, [], 3584], [3584, [2048], 1536], [3584, [2048, 1536], 0], [100, [200], 0]];
  for (const [total, live, free] of table) assert.equal(freeMib(total, live), free);
});

Deno.test("recovery ends each live state and writes one terminal event", () =>
  withLock(async (world, lock) => {
    const table = [
      ["starting", "interrupted", "invalid", "scheduler_restart"],
      ["running", "interrupted", "invalid", "scheduler_restart"],
      ["finalizing", "interrupted", "invalid", "scheduler_restart"],
      ["cancelling", "cancelled", "partial", null],
    ] as const;
    const ids: string[] = [];
    for (const [state] of table) ids.push((await seedAttempt(world, state)).id);
    assert.equal(await recover(lock), 4);
    assert.equal(await recover(lock), 0);
    for (const [i, [, state, validity, error_code]] of table.entries()) {
      assert.deepEqual(await attemptRow(world, ids[i]), { state, validity, error_code });
      const [{ n }] = await world.sql<{ n: number }[]>`
        select count(*)::int as n from app.events where attempt_id = ${ids[i]} and kind = 'terminal'`;
      assert.equal(n, 1);
    }
  }));

Deno.test("claims are FIFO and never return one attempt twice", () =>
  withLock(async (world, lock) => {
    const queued = [];
    for (let i = 0; i < 20; i++) queued.push((await queue(world)).id);
    const claimed = [];
    for (let i = 0; i < 10; i++) {
      const pair = await Promise.all([
        claim(lock, world.engines, 4096, 4096),
        claim(lock, world.engines, 4096, 4096),
      ]);
      claimed.push(...pair.map((c) => c!.attemptId));
    }
    assert.equal(new Set(claimed).size, 20);
    assert.deepEqual([...claimed].sort(), [...queued].sort());
    for (let i = 0; i < 20; i += 2) {
      assert.deepEqual(claimed.slice(i, i + 2).sort(), queued.slice(i, i + 2).sort(), `pair ${i / 2}`);
    }
    assert.equal(await claim(lock, world.engines, 4096, 4096), null);
  }));

Deno.test("a head that does not fit blocks; one larger than the machine fails", () =>
  withLock(async (world, lock) => {
    const big = await queue(world, { memoryBudgetMib: 2000 });
    await queue(world, { memoryBudgetMib: 10 });
    assert.equal(await claim(lock, world.engines, 1000, 3584), null);
    assert.equal((await attemptRow(world, big.id)).state, "queued");

    await world.reset();
    const exact = await queue(world, { memoryBudgetMib: 3584 });
    assert.equal((await claim(lock, world.engines, 3584, 3584))?.attemptId, exact.id);
    const over = await queue(world, { memoryBudgetMib: 3585 });
    assert.equal(await claim(lock, world.engines, 3584, 3584, world.log), null);
    assert.deepEqual(await attemptRow(world, over.id), { state: "failed", validity: "invalid", error_code: "budget_exceeded" });
    assertEvent(world.lines, "attempt_terminal", { code: "budget_exceeded", attempt_id: over.id });
  }));

Deno.test("a deleted project's head and an unregistered edition are passed over", () =>
  withLock(async (world, lock) => {
    const hidden = await queue(world);
    await world.sql`update app.projects set deleted_at = clock_timestamp(), purge_at = clock_timestamp() where id = ${hidden.projectId}`;
    const quantum = await queue(world, { edition: "quantum" });
    const next = await queue(world);
    const onlyMaterials: Engine[] = world.engines.filter((e) => e.edition === "materials");
    const taken = await claim(lock, onlyMaterials, 4096, 4096);
    assert.deepEqual(taken, { attemptId: next.id, jobId: next.jobId, edition: "materials", memoryBudgetMib: 64 });
    assert.equal((await attemptRow(world, hidden.id)).state, "queued");
    assert.equal((await attemptRow(world, quantum.id)).state, "queued");
    const [row] = await world.sql<{ worker_digest: string; engine_version: string }[]>`
      select worker_digest, engine_version from app.attempts where id = ${next.id}`;
    assert.deepEqual({ ...row }, { worker_digest: world.engines[0].digest, engine_version: "0.1.0" });
  }));

Deno.test("200 cancels racing a claim end cancelled or flagged; start honours the flag", () =>
  withLock(async (world, lock) => {
    for (let i = 0; i < 200; i++) {
      const { id } = await queue(world);
      await Promise.all([
        claim(lock, world.engines, 4096, 4096),
        world.sql.begin((tx) => cancelAttempt(tx, id)),
      ]);
      const [row] = await world.sql<{ state: string; flagged: boolean }[]>`
        select state, cancel_requested_at is not null as flagged from app.attempts where id = ${id}`;
      assert.ok(row.flagged, `race ${i}`);
      assert.ok(row.state === "cancelled" || row.state === "starting", `race ${i}: ${row.state}`);
      if (row.state === "starting") assert.equal(await start(world.sql, id), "cancelling");
    }
    const plain = await seedAttempt(world, "starting");
    assert.equal(await start(world.sql, plain.id), "running");
    assert.equal(await start(world.sql, plain.id), "lost");
  }));

Deno.test("with only the quantum engine registered its runs are claimed with its version", () =>
  withLock(async (world, lock) => {
    const run = await queue(world, { edition: "quantum" });
    const onlyQuantum = world.engines.filter((e) => e.edition === "quantum");
    assert.equal((await claim(lock, onlyQuantum, 4096, 4096))?.attemptId, run.id);
    const [row] = await world.sql<{ engine_version: string }[]>`select engine_version from app.attempts where id = ${run.id}`;
    assert.equal(row.engine_version, "0.1.0");
  }));
