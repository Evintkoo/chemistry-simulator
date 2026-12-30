// Two schedulers, a full queue, kills and lost connections. Needs the Linux test image (tests/backend/run.py).
import assert from "node:assert/strict";
import { assertEvent } from "./helpers/logs.ts";
import { allEnded, queueRun, states, until } from "./helpers/queue.ts";
import { makeWorld, type World } from "./helpers/world.ts";

async function withScheduler(run: (world: World, env: Record<string, string>) => Promise<void>): Promise<void> {
  const world = await makeWorld(import.meta.url);
  const workDir = await Deno.makeTempDir({ dir: "/work" });
  try {
    await run(world, { BSTUDIO_WORK_DIR: workDir });
  } finally {
    await world.close();
    await Deno.remove(workDir, { recursive: true });
  }
}

const started = (world: World, lines: string[]) =>
  until("the scheduler", () => Promise.resolve(lines.some((l) => l.includes('"scheduler_started"'))));

const inState = (world: World, id: string, state: string) =>
  until(`${id} ${state}`, async () => (await states(world)).get(id)?.state === state);

Deno.test("a second scheduler exits 3 and changes nothing", () =>
  withScheduler(async (world, env) => {
    const first = world.runScheduler({ env });
    await started(world, first.lines);
    const id = await queueRun(world, { holdMs: 60_000 });
    await inState(world, id, "running");
    // What a second scheduler could change: it recovers and claims. The first one's run goes on advancing `seq`.
    const owned = () =>
      world.sql`select id, attempt_no, state, validity, error_code, started_at, finished_at, cancel_requested_at, worker_digest
        from app.attempts`;
    const before = await owned();
    assert.equal((await world.runScheduler({ env }).status).code, 3);
    assert.deepEqual(await owned(), before);
  }));

Deno.test("50 queued attempts run once each in 2 slots", () =>
  withScheduler(async (world, env) => {
    const ids = [];
    for (let i = 0; i < 50; i++) ids.push(await queueRun(world));
    world.runScheduler({ env: { ...env, BSTUDIO_SLOTS: "2" } });
    await until("every run", allEnded(world), 300_000);
    const ended = await states(world);
    for (const id of ids) assert.equal(ended.get(id)!.state, "succeeded");
    const events = await world.sql<{ n: number }[]>`
      select count(*)::int as n from app.events where kind = 'terminal' group by attempt_id`;
    assert.deepEqual(events.map((e) => e.n), Array(50).fill(1));
  }));

Deno.test("F6: a scheduler killed mid-run is followed by interrupted scheduler_restart", () =>
  withScheduler(async (world, env) => {
    const first = world.runScheduler({ env });
    const id = await queueRun(world, { holdMs: 60_000 });
    await inState(world, id, "running");
    first.child.kill("SIGKILL");
    await first.status;
    const second = world.runScheduler({ env });
    await inState(world, id, "interrupted");
    assert.equal((await states(world)).get(id)!.code, "scheduler_restart");
    await started(world, second.lines);
    assertEvent(second.lines, "scheduler_started", { interrupted_count: 1 });
  }));

Deno.test("losing the database mid-run exits 1; the restart never reports a success", () =>
  withScheduler(async (world, env) => {
    const first = world.runScheduler({ env });
    const id = await queueRun(world, { holdMs: 3000 });
    await inState(world, id, "running");
    // What a database restart does to this scheduler's connections.
    await world.sql`select pg_terminate_backend(pid) from pg_stat_activity
      where datname = current_database() and pid <> pg_backend_pid()`;
    assert.equal((await first.status).code, 1);
    assertEvent(first.lines, "scheduler_lock_lost");
    world.runScheduler({ env });
    await until("a terminal state", allEnded(world));
    assert.notEqual((await states(world)).get(id)!.state, "succeeded");
  }));

Deno.test("an attempt that cannot even be abandoned stops the scheduler with 1", () =>
  withScheduler(async (world, env) => {
    await Deno.writeTextFile(`${world.dataDir}/objects`, "a file where the directory belongs");
    await world.sql.unsafe(`
      create function app.refuse_abandon() returns trigger language plpgsql as
        $$ begin if new.error_code = 'commit_failed' then raise exception 'refused'; end if; return new; end $$;
      create trigger refuse_abandon before update on app.attempts for each row execute function app.refuse_abandon()`);
    await queueRun(world);
    assert.equal((await world.runScheduler({ env }).status).code, 1);
  }));
