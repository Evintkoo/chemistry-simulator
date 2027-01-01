import assert from "node:assert/strict";
import type { Claim, Deps, WorkerResult } from "./supervisor.ts";
import {
  directoryBytes,
  OOM_EVENTS_PATH,
  parseOomKills,
  parseVmHwm,
  readOr,
  storeEvent,
  supervise,
} from "./supervisor.ts";
import { cancelAttempt, writeLiveControl } from "@bstudio/server-kit";
import { pidsRunningAs, slotId } from "./limits.ts";
import { queueRun, states, until } from "../../../tests/backend/helpers/queue.ts";
import { makeWorld, type ProbeOptions, type World } from "../../../tests/backend/helpers/world.ts";
import { manifestOf, sha } from "./testdata/output.ts";

Deno.test("parseOomKills reads the oom_kill counter", () => {
  assert.equal(parseOomKills("low 0\nhigh 0\nmax 3\noom 2\noom_kill 7\noom_group_kill 1\n"), 7);
  assert.equal(parseOomKills("oom 2\noom_group_kill 1\n"), 0);
  assert.equal(parseOomKills(""), 0);
});

Deno.test("linux: a status file whose process is reaped before the read counts as gone", async () => {
  const child = new Deno.Command("sleep", { args: ["60"] }).spawn();
  // Opened while it lives: reading this handle after the reap gives the ESRCH a late read of the path can give.
  const status = await Deno.open(`/proc/${child.pid}/status`);
  child.kill("SIGKILL");
  await child.status;
  try {
    assert.equal(await readOr(status, "gone"), "gone");
  } finally {
    status.close();
  }
  assert.equal(await readOr(`/proc/${child.pid}/status`, "gone"), "gone");
});

Deno.test("parseVmHwm gives whole MiB, rounded up", () => {
  assert.equal(parseVmHwm("Name:\tw\nVmHWM:\t    2048 kB\n"), 2);
  assert.equal(parseVmHwm("VmHWM:\t2049 kB\n"), 3);
  assert.equal(parseVmHwm("Name:\tw\nState:\tZ (zombie)\n"), null);
});

Deno.test("directoryBytes goes on past files that vanish during the walk", async () => {
  const dir = await Deno.makeTempDir();
  try {
    await Deno.mkdir(`${dir}/sub`);
    for (let i = 0; i < 100; i++) await Deno.writeFile(`${dir}/${i % 2 ? "sub/" : ""}keep${i}`, new Uint8Array(1000));
    let stop = false;
    const churn = (async () => {
      while (!stop) {
        for (let i = 0; i < 100; i++) await Deno.writeTextFile(`${dir}/gone${i}`, "");
        for (let i = 0; i < 100; i++) await Deno.remove(`${dir}/gone${i}`);
      }
    })();
    try {
      // The empty churn files add nothing, so every walk must count exactly the files that stay.
      for (let walk = 0; walk < 200; walk++) assert.equal(await directoryBytes(dir), 100_000);
    } finally {
      stop = true;
      await churn;
    }
  } finally {
    await Deno.remove(dir, { recursive: true });
  }
});

Deno.test("directoryBytes does not follow links and counts a missing directory as empty", async () => {
  const dir = await Deno.makeTempDir();
  const outside = await Deno.makeTempFile();
  try {
    await Deno.writeFile(outside, new Uint8Array(5000));
    await Deno.symlink(outside, `${dir}/link`);
    await Deno.writeFile(`${dir}/own`, new Uint8Array(7));
    assert.equal(await directoryBytes(dir), 7);
    assert.equal(await directoryBytes(`${dir}/absent`), 0);
  } finally {
    await Deno.remove(dir, { recursive: true });
    await Deno.remove(outside);
  }
});

// The tests below need Linux, root, prlimit and the probe binary.

type Run = { world: World; deps: (slot?: number, oomEventsPath?: string) => Deps };

async function withWorld(run: (r: Run) => Promise<void>): Promise<void> {
  const world = await makeWorld(import.meta.url);
  const workDir = await Deno.makeTempDir({ dir: "/work" });
  await Deno.chmod(workDir, 0o711);
  const deps = (slot = 0, oomEventsPath = OOM_EVENTS_PATH): Deps => ({
    sql: world.sql,
    config: { ...world.config, workDir },
    log: world.log,
    engines: world.engines,
    checkpoint: () => {},
    slot,
    pollMs: 100,
    oomEventsPath,
  });
  try {
    await run({ world, deps });
  } finally {
    await world.close();
    await Deno.remove(workDir, { recursive: true });
  }
}

/** Queues a probe run and claims it as the scheduler would. */
async function claimed(world: World, o: ProbeOptions = {}): Promise<Claim> {
  const attemptId = await queueRun(world, o);
  const [row] = await world.sql<{ job_id: string }[]>`
    update app.attempts set state = 'starting', started_at = clock_timestamp() where id = ${attemptId} returning job_id`;
  return { attemptId, jobId: row.job_id, edition: "materials", memoryBudgetMib: o.memoryBudgetMib ?? 64 };
}

const ended = (r: WorkerResult) => ({ state: r.state, code: r.code });
const running = (world: World, id: string) => until(`${id} running`, async () => (await states(world)).get(id)?.state === "running");

/** The worker process of slot 0, once it is up. */
async function workerPid(): Promise<number> {
  let pids: readonly number[] = [];
  await until("the worker", async () => (pids = await pidsRunningAs(slotId(0))).length > 0);
  return pids[0];
}

Deno.test("linux: each probe ending has its state and code", () =>
  withWorld(async ({ world, deps }) => {
    const table: [string, string, string | null][] = [
      ["succeeded", "succeeded", null],
      ["nonconverged", "nonconverged", null],
      ["failed", "failed", "non_finite"],
      ["trap", "failed", "worker_trap"],
      ["exit_without_terminal", "failed", "protocol_violation"],
      ["oversized_line", "failed", "protocol_violation"],
    ];
    for (const [finish, state, code] of table) {
      assert.deepEqual(ended(await supervise(await claimed(world, { finish }), deps())), { state, code }, finish);
    }
    assert.deepEqual(await pidsRunningAs(slotId(0)), []);
  }));

Deno.test("linux: a killed worker is interrupted, or oom_killed when the counter rose", () =>
  withWorld(async ({ world, deps }) => {
    const events = await Deno.makeTempFile();
    await Deno.writeTextFile(events, "oom_kill 0\n");
    for (const [raise, state, code] of [[false, "interrupted", "worker_killed"], [true, "failed", "oom_killed"]] as const) {
      const job = await claimed(world, { holdMs: 60_000 });
      const run = supervise(job, deps(0, events));
      await running(world, job.attemptId);
      const pid = await workerPid();
      if (raise) await Deno.writeTextFile(events, "oom_kill 1\n");
      Deno.kill(pid, "SIGKILL");
      assert.deepEqual(ended(await run), { state, code });
    }
  }));

Deno.test("linux: F8 a run past its wall limit is interrupted", () =>
  withWorld(async ({ world, deps }) => {
    const result = await supervise(await claimed(world, { holdMs: 60_000, wallLimitS: 1 }), deps());
    assert.deepEqual(ended(result), { state: "interrupted", code: "wall_timeout" });
    assert.ok(result.wallMs < 5000, `${result.wallMs} ms`);
  }));

Deno.test("linux: a paused live run is still ended by the absolute limit of a live run", () =>
  withWorld(async ({ world, deps }) => {
    const job = await claimed(world, { finish: "hang", wallLimitS: 1 });
    await writeLiveControl(world.dataDir, job.attemptId, { paused: true, stepsPerSecond: 30 });
    const live = world.engines.map((e) => ({ ...e, features: [...e.features, "live"] }));
    // The pause holds the 1 s wall limit, so only the live limit, shortened from 12 h, can end this.
    const result = await supervise(job, { ...deps(), engines: live, liveMaxMs: 3000 });
    assert.deepEqual(ended(result), { state: "interrupted", code: "wall_timeout" });
    assert.ok(result.wallMs >= 3000 && result.wallMs < 8000, `${result.wallMs} ms`);
  }));

Deno.test("linux: cancel stops a polite worker within 5 s and a hanging one after 3 s", () =>
  withWorld(async ({ world, deps }) => {
    for (const [finish, least] of [["succeeded", 0], ["hang", 3000]] as const) {
      const job = await claimed(world, { holdMs: finish === "hang" ? 0 : 60_000, finish });
      const run = supervise(job, deps());
      await running(world, job.attemptId);
      const started = performance.now();
      await world.sql.begin((tx) => cancelAttempt(tx, job.attemptId));
      assert.deepEqual(ended(await run), { state: "cancelled", code: null }, finish);
      const took = performance.now() - started;
      assert.ok(took >= least && took < 5000, `${finish}: ${took} ms`);
    }
  }));

Deno.test("linux: two files that together pass the output limit are disk_exceeded", () =>
  withWorld(async ({ world, deps }) => {
    // Each file is under --fsize; only the count of the whole directory sees it.
    const job = await claimed(world, { extraArtifactBytes: 700_000, outputBytes: 700_100 });
    assert.deepEqual(ended(await supervise(job, deps())), { state: "failed", code: "disk_exceeded" });
  }));

Deno.test("linux: staged inputs equal their sources and a damaged one is input_integrity", () =>
  withWorld(async ({ world, deps }) => {
    const data = new TextEncoder().encode("previous output");
    // A whole manifest/1: the worker verifies every named input, not only the files.
    const checkpoint = { path: "checkpoint.bin", kind: "checkpoint", bytes: data, dtype: "", shape: [], units: "" };
    const manifest = new TextEncoder().encode(JSON.stringify(manifestOf(sha("previous"), [checkpoint], "cancelled", "invalid")));
    const source = await world.seedResult([
      { name: "checkpoint.bin", bytes: data },
      { name: "manifest.json", bytes: manifest },
    ], { state: "cancelled" });
    const resume = async () => {
      const job = await claimed(world, { holdMs: 1500 });
      await world.sql`update app.attempts set resume_of = ${source.attemptId} where id = ${job.attemptId}`;
      return job;
    };
    const job = await resume();
    const run = supervise(job, deps());
    await running(world, job.attemptId);
    const dir = `${deps().config.workDir}/${job.attemptId}/in/inputs/previous`;
    assert.equal(sha(await Deno.readFile(`${dir}/checkpoint.bin`)), sha(data));
    assert.equal(sha(await Deno.readFile(`${dir}/manifest.json`)), sha(manifest));
    assert.equal((await run).state, "succeeded");

    await Deno.writeTextFile(`${world.dataDir}/objects/${sha(data).slice(0, 2)}/${sha(data)}`, "changed");
    assert.deepEqual(ended(await supervise(await resume(), deps())), { state: "failed", code: "input_integrity" });
  }));

Deno.test("only what is gone counts as gone: other failures to read are errors", async () => {
  const dir = await Deno.makeTempDir();
  try {
    await assert.rejects(readOr(dir, "gone"), /os error 21/);
    await Deno.writeTextFile(`${dir}/file`, "");
    const empty = await Deno.open(`${dir}/file`);
    try {
      assert.equal(await readOr(empty, "gone"), ""); // at its end, which is not the same as gone
    } finally {
      empty.close();
    }
    await assert.rejects(directoryBytes(`${dir}/file`), Deno.errors.NotADirectory);
  } finally {
    await Deno.remove(dir, { recursive: true });
  }
});

/** A new revision like the run's own, with these inputs or digest; the run's job then points at it. */
async function reRecipe(world: World, attemptId: string, o: { inputs?: unknown; configSha256?: string }) {
  const [{ id, job_id }] = await world.sql<{ id: string; job_id: string }[]>`
    insert into app.recipe_revisions (project_id, structure_id, action, config, config_sha256, inputs, estimate, memory_budget_mib)
    select r.project_id, r.structure_id, r.action, r.config, coalesce(${o.configSha256 ?? null}::text, r.config_sha256),
           coalesce(${o.inputs === undefined ? null : JSON.stringify(o.inputs)}::text::jsonb, r.inputs), r.estimate, r.memory_budget_mib
      from app.recipe_revisions r join app.jobs j on j.recipe_id = r.id join app.attempts a on a.job_id = j.id
     where a.id = ${attemptId}
    returning id, (select job_id from app.attempts where id = ${attemptId}) as job_id`;
  await world.sql`update app.jobs set recipe_id = ${id} where id = ${job_id}`;
}

Deno.test("linux: an input that cannot be staged whole and unchanged is input_integrity", () =>
  withWorld(async ({ world, deps }) => {
    const manifest = new TextEncoder().encode(JSON.stringify({ artifacts: [{ path: "absent.bin" }] }));
    const empty = await world.seedResult([], { state: "cancelled" });
    const short = await world.seedResult([{ name: "manifest.json", bytes: manifest }], { state: "cancelled" });
    const table: [string, (id: string) => Promise<unknown>][] = [
      ["a config that differs from its digest", (id) => reRecipe(world, id, { configSha256: "0".repeat(64) })],
      ["an input of an unknown name", (id) => reRecipe(world, id, { inputs: [{ name: "..", attemptId: empty.attemptId }] })],
      ["a source run without a manifest", (id) => reRecipe(world, id, { inputs: [{ name: "run", attemptId: empty.attemptId }] })],
      ["a listed file that was not stored", (id) => reRecipe(world, id, { inputs: [{ name: "run", attemptId: short.attemptId }] })],
    ];
    const integrity = { state: "failed", code: "input_integrity" };
    for (const [name, damage] of table) {
      const job = await claimed(world);
      await damage(job.attemptId);
      assert.deepEqual(ended(await supervise(job, deps())), integrity, name);
    }
    const unknown = { ...await claimed(world), attemptId: crypto.randomUUID() };
    assert.deepEqual(ended(await supervise(unknown, deps())), integrity, "an attempt that is not there");
  }));

Deno.test("linux: a run that cannot be started does not start a worker", () =>
  withWorld(async ({ world, deps }) => {
    const noEngine = await supervise(await claimed(world), { ...deps(), engines: [] });
    assert.deepEqual(ended(noEngine), { state: "failed", code: "start_failed" });

    const cancelled = await claimed(world);
    await world.sql`update app.attempts set cancel_requested_at = clock_timestamp() where id = ${cancelled.attemptId}`;
    assert.deepEqual(ended(await supervise(cancelled, deps())), { state: "cancelled", code: null });

    const moved = await claimed(world);
    await world.sql`update app.attempts set state = 'interrupted', validity = 'invalid' where id = ${moved.attemptId}`;
    assert.deepEqual(ended(await supervise(moved, deps())), { state: "failed", code: "start_failed" });

    // A work directory left over from before is not written into.
    const taken = await claimed(world);
    await Deno.mkdir(`${deps().config.workDir}/${taken.attemptId}`);
    await assert.rejects(supervise(taken, deps()), Deno.errors.AlreadyExists);
    assert.deepEqual(await pidsRunningAs(slotId(0)), []);
  }));

Deno.test("a warning of the worker is stored as its code alone", () =>
  withWorld(async ({ world }) => {
    const { attemptId } = await world.seedResult([], { state: "running" });
    await storeEvent(world.sql, attemptId, {
      protocol: "1.0",
      type: "event",
      job_id: "j",
      attempt_id: attemptId,
      seq: 1,
      kind: "warning",
      code: "w",
      message: "free text",
    });
    const [{ body }] = await world.sql<{ body: unknown }[]>`
      select body from app.events where attempt_id = ${attemptId} and kind = 'warning'`;
    assert.deepEqual(body, { type: "warning", code: "w" });
  }));

Deno.test("linux: a live folder filled past its limit ends the run as disk_exceeded", () =>
  withWorld(async ({ world, deps }) => {
    const job = await claimed(world, { finish: "hang" });
    await writeLiveControl(world.dataDir, job.attemptId, { paused: false, stepsPerSecond: 0 });
    const engines = world.engines.map((e) => ({ ...e, features: [...e.features, "live"] }));
    const run = supervise(job, { ...deps(), engines });
    await running(world, job.attemptId);
    await workerPid();
    await Deno.writeFile(`${deps().config.workDir}/${job.attemptId}/live/junk`, new Uint8Array(9 << 20));
    assert.deepEqual(ended(await run), { state: "failed", code: "disk_exceeded" });
  }));

Deno.test("linux: an output folder that cannot be measured kills the run and gives no outcome", () =>
  withWorld(async ({ world, deps }) => {
    const job = await claimed(world, { finish: "hang" });
    const run = supervise(job, deps());
    const failed = assert.rejects(run, Deno.errors.NotADirectory);
    await running(world, job.attemptId);
    await workerPid();
    const out = `${deps().config.workDir}/${job.attemptId}/out`;
    await Deno.remove(out, { recursive: true });
    await Deno.writeTextFile(out, "");
    await failed;
    assert.deepEqual(await pidsRunningAs(slotId(0)), []);
  }));

Deno.test("linux: an event the database cannot take for a reason of ours gives no outcome", () =>
  withWorld(async ({ world, deps }) => {
    await world.sql.unsafe(`create function app.refuse_for_test() returns trigger language plpgsql as
      $$ begin raise exception 'refused by the test'; end $$`);
    await world.sql.unsafe(`create trigger refuse_for_test before insert on app.events for each row
      when (new.kind = 'metrics') execute function app.refuse_for_test()`);
    const job = await claimed(world, { holdMs: 60_000 });
    await assert.rejects(supervise(job, deps()), /a worker event could not be stored/);
    assert.deepEqual(await pidsRunningAs(slotId(0)), []);
  }));
