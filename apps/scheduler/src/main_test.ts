// The real scheduler process against failures of its database, its disk and its slots. Needs the Linux test image.
import assert from "node:assert/strict";
import { migrate } from "@bstudio/server-kit";
import { slotId } from "./limits.ts";
import { assertEvent, parseLines } from "../../../tests/backend/helpers/logs.ts";
import { queueRun, states, until } from "../../../tests/backend/helpers/queue.ts";
import { makeWorld, MIGRATIONS, type Spawned, type World } from "../../../tests/backend/helpers/world.ts";

const HERE = new URL(".", import.meta.url).pathname;

type Setup = { world: World; env: Record<string, string> };

async function withWorld(run: (s: Setup) => Promise<void>, o: { migrate?: boolean } = {}): Promise<void> {
  const world = await makeWorld(import.meta.url, o);
  const workDir = await Deno.makeTempDir({ dir: "/work" });
  try {
    await run({ world, env: { BSTUDIO_WORK_DIR: workDir } });
  } finally {
    await world.close();
    await Deno.remove(workDir, { recursive: true });
  }
}

const logged = (scheduler: Spawned, event: string) =>
  until(event, () => Promise.resolve(parseLines(scheduler.lines).some((line) => line.event === event)));

const inState = (world: World, id: string, state: string) =>
  until(`${id} ${state}`, async () => (await states(world)).get(id)?.state === state);

/** The database itself refuses the rows that match: a real error at the statement that writes them. */
async function refuse(world: World, on: "insert" | "update", table: string, when: string) {
  await world.sql.unsafe(`create or replace function app.refuse_for_test() returns trigger language plpgsql as
    $$ begin raise exception 'refused by the test'; end $$`);
  await world.sql.unsafe(`create trigger refuse_for_test before ${on} on app.${table} for each row when (${when})
    execute function app.refuse_for_test()`);
  return () => world.sql.unsafe(`drop trigger refuse_for_test on app.${table}`);
}

const artifacts = async (world: World, id: string) =>
  (await world.sql`select 1 from app.artifacts where attempt_id = ${id}`).length;

Deno.test("a configuration that cannot be read exits 2", () =>
  withWorld(async ({ world, env }) => {
    const scheduler = world.runScheduler({ env: { ...env, DATABASE_URL: "" } });
    assert.equal((await scheduler.status).code, 2);
  }));

Deno.test("the scheduler waits for the schema before it touches the queue", () =>
  withWorld(async ({ world, env }) => {
    const scheduler = world.runScheduler({ env });
    // It takes its lock and then looks for the schema: only from here on is it waiting for one.
    await until("the scheduler's lock", async () =>
      (await world.sql`select 1 from pg_locks where locktype = 'advisory' and classid = 42001 and objid = 1
        and database = (select oid from pg_database where datname = current_database())`).length === 1);
    await new Promise((done) => setTimeout(done, 2000));
    assert.equal(parseLines(scheduler.lines).some((line) => line.event === "scheduler_started"), false);
    await migrate(world.sql, MIGRATIONS);
    await logged(scheduler, "scheduler_started");
  }, { migrate: false }));

Deno.test("a claim the database refuses exits 1", () =>
  withWorld(async ({ world, env }) => {
    const scheduler = world.runScheduler({ env });
    await logged(scheduler, "scheduler_started");
    await refuse(world, "update", "attempts", "new.state = 'starting'");
    const id = await queueRun(world);
    assert.equal((await scheduler.status).code, 1);
    assertEvent(scheduler.lines, "scheduler_lock_lost", { code: "P0001" });
    assert.equal((await states(world)).get(id)!.state, "queued");
  }));

Deno.test("a run that can be neither committed nor abandoned ends the scheduler, never as a success", () =>
  withWorld(async ({ world, env }) => {
    await refuse(world, "insert", "events", "new.kind = 'terminal'");
    const id = await queueRun(world);
    const scheduler = world.runScheduler({ env });
    assert.equal((await scheduler.status).code, 1);
    assert.equal(parseLines(scheduler.lines).filter((line) => line.event === "internal_error").length, 2);
    assert.equal((await states(world)).get(id)!.state, "finalizing");
    assert.equal(await artifacts(world, id), 0);
  }));

Deno.test("an export queue that cannot be read is logged and the runs go on", () =>
  withWorld(async ({ world, env }) => {
    await world.sql`insert into app.exports (attempt_ids, idempotency_key, request_sha256)
      values ('{}', ${crypto.randomUUID()}, 'x')`;
    await refuse(world, "update", "exports", "new.state = 'running'");
    const scheduler = world.runScheduler({ env });
    await logged(scheduler, "internal_error");
    const id = await queueRun(world);
    await inState(world, id, "succeeded");
    assert.equal((await world.sql`select state from app.exports`)[0].state, "queued");
  }));

/** Processes under the first slot's uid that keep appearing until `stop`. */
const churn = () => `python3 -I ${HERE}testdata/churn.py ${slotId(0)}`;

Deno.test("linux: a slot that cannot be emptied stores nothing and is not used again until it is empty", () =>
  withWorld(async ({ world, env }) => {
    const pidFile = `${world.root}/churn.pid`;
    const stop = async () => Deno.kill(Number(await Deno.readTextFile(pidFile)), "SIGKILL");
    const emptied = (n: number) =>
      until("slot_emptied", () =>
        Promise.resolve(parseLines(scheduler.lines).filter((line) => line.step === "slot_emptied").length === n));

    // First: the commit fails after the worker is gone, and the slot cannot be emptied then.
    const lift = await refuse(world, "insert", "events", "new.body->>'state' = 'succeeded'");
    const first = await queueRun(world);
    const scheduler = world.runScheduler({
      script: `${HERE}testdata/hook-main.ts`,
      env: { ...env, HOOK_AT: "C02", HOOK: `${churn()} >/dev/null 2>&1 & echo -n $! > ${pidFile}` },
    });
    await inState(world, first, "failed");
    assert.equal((await states(world)).get(first)!.code, "commit_failed");
    assert.equal(await artifacts(world, first), 0);
    await lift();
    const second = await queueRun(world);
    await new Promise((done) => setTimeout(done, 1500));
    assert.equal((await states(world)).get(second)!.state, "queued"); // the only slot is closed
    await stop();
    await emptied(1);
    await inState(world, second, "succeeded");

    // Then: the processes are there when the worker ends, so its output cannot be trusted.
    const third = await queueRun(world, { holdMs: 2000 });
    await inState(world, third, "running");
    const others = new Deno.Command("/bin/sh", { args: ["-c", `exec ${churn()}`] }).spawn();
    try {
      await inState(world, third, "failed");
      assert.equal((await states(world)).get(third)!.code, "commit_failed");
      assert.equal(await artifacts(world, third), 0);
      assertEvent(scheduler.lines, "worker_protocol_error", { code: "slot_not_empty", attempt_id: third });
    } finally {
      others.kill("SIGKILL");
      await others.status;
    }
    await emptied(2);
  }));
