import assert from "node:assert/strict";
import { reduceAttempt } from "@bstudio/domain-core/attempt";
import type { AttemptState } from "@bstudio/contracts";
import { cancelAttempt, objectPath, type Tx } from "@bstudio/server-kit";
import { until } from "../../../tests/backend/helpers/queue.ts";
import { recover } from "./claim.ts";
import { abandon, ceiling, commit } from "./commit.ts";
import { acquireLock } from "./lock.ts";
import { assertEvent } from "../../../tests/backend/helpers/logs.ts";
import { makeWorld, type World } from "../../../tests/backend/helpers/world.ts";
import {
  artifactNames,
  attemptRow,
  commitDeps,
  probeFiles,
  seedAttempt,
  sha,
  terminalLine,
  workerResult,
} from "./testdata/output.ts";

const ALL = ["checkpoint.bin", "diagnostics.jsonl", "forces.bsar", "manifest.json", "positions.bsar"];

async function withWorld(run: (world: World) => Promise<void>): Promise<void> {
  const world = await makeWorld(import.meta.url);
  try {
    await run(world);
  } finally {
    await world.close();
  }
}

const cancel = (world: World, id: string) => world.sql.begin((tx) => cancelAttempt(tx, id));

async function pythonDigest(path: string): Promise<string> {
  const code = "import hashlib,sys;sys.stdout.write(hashlib.sha256(open(sys.argv[1],'rb').read()).hexdigest())";
  const out = await new Deno.Command("python3", { args: ["-I", "-c", code, path] }).output();
  assert.ok(out.success);
  return new TextDecoder().decode(out.stdout);
}

async function exists(path: string): Promise<boolean> {
  return await Deno.stat(path).then(() => true, () => false);
}

Deno.test("a succeeded run stores every file under its digest, once", () =>
  withWorld(async (world) => {
    const first = await seedAttempt(world, "running");
    const second = await seedAttempt(world, "running");
    for (const attempt of [first, second]) {
      const result = await workerResult(world, attempt, "succeeded");
      assert.equal(await commit(attempt.id, result, commitDeps(world)), "committed");
      assert.equal(await exists(`${world.workDir}/${attempt.id}`), false);
    }
    assert.deepEqual(await attemptRow(world, first.id), { state: "succeeded", validity: "accepted", error_code: null });
    assert.deepEqual(await artifactNames(world, first.id), ALL);
    const rows = await world.sql<{ sha256: string; shape: string[] | null; payload_offset: number | null; name: string }[]>`
      select name, sha256, shape, payload_offset from app.artifacts where attempt_id = ${first.id}`;
    for (const row of rows) assert.equal(await pythonDigest(objectPath(world.dataDir, row.sha256)), row.sha256);
    const forces = rows.find((r) => r.name === "forces.bsar")!;
    assert.deepEqual(forces.shape?.map(Number), [2, 3]);
    const stored = await Deno.readFile(objectPath(world.dataDir, forces.sha256));
    assert.equal(new DataView(stored.buffer).getFloat64(forces.payload_offset!, true), 1);
    const [{ files }] = await world.sql<{ files: number }[]>`select count(distinct sha256)::int as files from app.artifacts
      where name <> 'manifest.json'`;
    assert.equal(files, 4);
    const [event] = await world.sql<{ body: unknown }[]>`
      select body from app.events where attempt_id = ${first.id} and kind = 'terminal'`;
    assert.deepEqual(event.body, { type: "terminal", state: "succeeded", validity: "accepted", code: null });
    assertEvent(world.lines, "attempt_terminal", { to: "succeeded", attempt_id: first.id });
  }));

Deno.test("what is kept depends on the state", () =>
  withWorld(async (world) => {
    const table = [
      ["failed", true, ["diagnostics.jsonl"]],
      ["failed", false, []],
      ["nonconverged", true, ALL],
      ["nonconverged", false, []],
      ["cancelled", true, ALL],
      ["cancelled", false, []],
    ] as const;
    for (const [state, manifest, names] of table) {
      const attempt = await seedAttempt(world, state === "cancelled" ? "cancelling" : "running");
      const result = await workerResult(world, attempt, state, { manifest });
      assert.equal(await commit(attempt.id, result, commitDeps(world)), "committed");
      assert.equal((await attemptRow(world, attempt.id)).state, state);
      assert.deepEqual(await artifactNames(world, attempt.id), [...names], `${state} ${manifest}`);
    }
  }));

Deno.test("a manifest that says partial is stored as partial everywhere", () =>
  withWorld(async (world) => {
    const attempt = await seedAttempt(world, "running");
    const result = await workerResult(world, attempt, "succeeded", { validity: "partial" });
    await commit(attempt.id, result, commitDeps(world));
    assert.deepEqual(await attemptRow(world, attempt.id), { state: "succeeded", validity: "partial", error_code: null });
    const rows = await world.sql<{ validity: string }[]>`
      select distinct validity from app.artifacts where attempt_id = ${attempt.id}`;
    assert.deepEqual(rows.map((r) => r.validity), ["partial"]);
    const [event] = await world.sql<{ validity: string }[]>`
      select body->>'validity' as validity from app.events where attempt_id = ${attempt.id} and kind = 'terminal'`;
    assert.equal(event.validity, "partial");
  }));

Deno.test("a file edited at C04 is artifact_mismatch and nothing is stored", () =>
  withWorld(async (world) => {
    const attempt = await seedAttempt(world, "running");
    const result = await workerResult(world, attempt, "succeeded");
    let edited = false;
    const deps = commitDeps(world, (point) => {
      if (point !== "C04" || edited) return;
      edited = true;
      for (const file of probeFiles()) Deno.writeTextFileSync(`${result.outDir}/${file.path}`, "changed");
      Deno.writeTextFileSync(`${result.outDir}/manifest.json`, "changed");
    });
    assert.equal(await commit(attempt.id, result, deps), "committed");
    assert.deepEqual(await attemptRow(world, attempt.id), {
      state: "failed",
      validity: "invalid",
      error_code: "artifact_mismatch",
    });
    assert.deepEqual(await artifactNames(world, attempt.id), []);
    assertEvent(world.lines, "artifact_integrity_failed", { attempt_id: attempt.id });
  }));

Deno.test("a bad digest with a cancel pending is cancelled, partial", () =>
  withWorld(async (world) => {
    const attempt = await seedAttempt(world, "cancelling");
    const result = await workerResult(world, attempt, "cancelled");
    await Deno.writeTextFile(`${result.outDir}/checkpoint.bin`, "xyz");
    await commit(attempt.id, result, commitDeps(world));
    assert.deepEqual(await attemptRow(world, attempt.id), { state: "cancelled", validity: "partial", error_code: null });
    assert.deepEqual(await artifactNames(world, attempt.id), []);
  }));

Deno.test("an attempt that already ended is stale and stays as it is", () =>
  withWorld(async (world) => {
    const attempt = await seedAttempt(world, "interrupted");
    const result = await workerResult(world, attempt, "succeeded");
    assert.equal(await commit(attempt.id, result, commitDeps(world)), "stale");
    assert.deepEqual(await attemptRow(world, attempt.id), { state: "interrupted", validity: "invalid", error_code: null });
    assert.deepEqual(await artifactNames(world, attempt.id), []);
    assertEvent(world.lines, "stale_commit_rejected", { attempt_id: attempt.id });
  }));

Deno.test("a store that cannot be written ends only that attempt: commit_failed, or cancelled", () =>
  withWorld(async (world) => {
    await Deno.writeTextFile(`${world.dataDir}/objects`, "a file where the directory belongs");
    for (const [pending, state] of [[false, "failed"], [true, "cancelled"]] as const) {
      const attempt = await seedAttempt(world, "running");
      const result = await workerResult(world, attempt, "succeeded");
      if (pending) await cancel(world, attempt.id);
      await assert.rejects(commit(attempt.id, result, commitDeps(world)));
      await abandon(attempt.id, commitDeps(world));
      assert.deepEqual(await attemptRow(world, attempt.id), { state, validity: "invalid", error_code: "commit_failed" });
      assert.deepEqual(await artifactNames(world, attempt.id), []);
      assert.equal(await exists(`${world.workDir}/${attempt.id}`), false);
    }
  }));

Deno.test("an accepted cancel wins however the worker ends", () =>
  withWorld(async (world) => {
    for (const state of ["succeeded", "nonconverged", "failed", "interrupted"] as const) {
      const attempt = await seedAttempt(world, "running");
      const result = await workerResult(world, attempt, state);
      assert.deepEqual(await cancel(world, attempt.id), { ok: true, value: "cancelling" });
      assert.equal(await commit(attempt.id, result, commitDeps(world)), "committed");
      assert.equal((await attemptRow(world, attempt.id)).state, "cancelled", state);
    }
  }));

Deno.test("200 cancels raced against commits never follow an accepted cancel with succeeded", () =>
  withWorld(async (world) => {
    // Both forced orders first, so the race below can end either way.
    const early = await seedAttempt(world, "running");
    const earlyResult = await workerResult(world, early, "succeeded");
    assert.equal((await cancel(world, early.id)).ok, true);
    await commit(early.id, earlyResult, commitDeps(world));
    assert.equal((await attemptRow(world, early.id)).state, "cancelled");
    const late = await seedAttempt(world, "running");
    await commit(late.id, await workerResult(world, late, "succeeded"), commitDeps(world));
    assert.equal((await cancel(world, late.id)).ok, false);
    assert.equal((await attemptRow(world, late.id)).state, "succeeded");

    for (let i = 0; i < 200; i++) {
      const attempt = await seedAttempt(world, "running");
      const result = await workerResult(world, attempt, "succeeded", { files: [] });
      const pause = new Promise((done) => setTimeout(done, Math.random() * 15));
      const [, answer] = await Promise.all([
        commit(attempt.id, result, commitDeps(world)),
        pause.then(() => cancel(world, attempt.id)),
      ]);
      const { state } = await attemptRow(world, attempt.id);
      assert.equal(state, answer.ok ? "cancelled" : "succeeded", `race ${i}`);
    }
  }));

Deno.test("every pair of states outside the commit table is refused", () => {
  const states = ["queued", "starting", "running", "cancelling", "finalizing", "succeeded", "failed", "cancelled",
    "interrupted", "nonconverged"] as const;
  const targets = ["succeeded", "nonconverged", "failed", "cancelled", "interrupted"] as const;
  const allowed: Record<string, string> = {
    "starting>failed": "invalid",
    "running>nonconverged": "partial",
    "running>failed": "invalid",
    "running>interrupted": "invalid",
    "finalizing>succeeded": "accepted",
    "finalizing>failed": "invalid",
    "cancelling>cancelled": "partial",
  };
  for (const from of states) {
    for (const to of targets) {
      const expected = allowed[`${from}>${to}`];
      if (expected === undefined) assert.throws(() => ceiling(from, to), `${from} to ${to}`);
      else assert.equal(ceiling(from, to), expected);
    }
  }
});

Deno.test("sql_matches_reducer: cancel, restart and every commit end where reduceAttempt says", () =>
  withWorld(async (world) => {
    const states: AttemptState[] = ["queued", "starting", "running", "cancelling", "finalizing", "succeeded", "failed",
      "cancelled", "interrupted", "nonconverged"];
    const next = (state: AttemptState, input: Parameters<typeof reduceAttempt>[1]) => {
      const result = reduceAttempt(state, input);
      return result.ok ? result.value : state;
    };
    for (const state of states) {
      const attempt = await seedAttempt(world, state);
      await cancel(world, attempt.id);
      assert.equal((await attemptRow(world, attempt.id)).state, next(state, "cancel"), `cancel in ${state}`);
    }
    const lock = await acquireLock(world.sql);
    assert.ok(lock);
    for (const state of states) {
      await world.reset();
      const attempt = await seedAttempt(world, state);
      await recover(lock);
      assert.equal((await attemptRow(world, attempt.id)).state, next(state, "restart"), `restart in ${state}`);
    }
    lock.release();
    for (const state of states) {
      for (const end of ["succeeded", "nonconverged", "failed", "cancelled", "interrupted"] as const) {
        const attempt = await seedAttempt(world, state);
        await commit(attempt.id, await workerResult(world, attempt, end), commitDeps(world));
        let expected = next(state, `worker_${end}`);
        if (expected === "finalizing" && state !== "finalizing") expected = next(expected, "committed");
        assert.equal((await attemptRow(world, attempt.id)).state, expected, `${end} in ${state}`);
      }
    }
  }));

Deno.test("a work directory that cannot be removed is an error, not a silent end", () =>
  withWorld(async (world) => {
    const file = `${world.root}/not-a-directory`;
    await Deno.writeTextFile(file, "");
    const deps = { ...commitDeps(world), config: { ...world.config, workDir: file } };
    await assert.rejects(abandon(crypto.randomUUID(), deps), Deno.errors.NotADirectory);
  }));

Deno.test("a commit for an attempt that does not exist is stale", () =>
  withWorld(async (world) => {
    const attempt = await seedAttempt(world, "running");
    const result = await workerResult(world, attempt, "succeeded");
    assert.equal(await commit(crypto.randomUUID(), result, commitDeps(world)), "stale");
  }));

Deno.test("an interrupted run stores nothing, not even the manifest its worker had written", () =>
  withWorld(async (world) => {
    const attempt = await seedAttempt(world, "running");
    const result = await workerResult(world, attempt, "interrupted");
    const digest = sha(await Deno.readFile(`${result.outDir}/manifest.json`));
    const ended = { ...result, terminal: terminalLine("succeeded", digest) };
    assert.equal(await commit(attempt.id, ended, commitDeps(world)), "committed");
    assert.deepEqual(await attemptRow(world, attempt.id), { state: "interrupted", validity: "invalid", error_code: null });
    assert.deepEqual(await artifactNames(world, attempt.id), []);
  }));

Deno.test("two files with the same content are both kept", () =>
  withWorld(async (world) => {
    const attempt = await seedAttempt(world, "running");
    const files = probeFiles();
    const twin = { ...files.find((f) => f.path === "checkpoint.bin")!, path: "checkpoint_copy.bin" };
    const result = await workerResult(world, attempt, "succeeded", { files: [...files, twin] });
    await commit(attempt.id, result, commitDeps(world));
    assert.deepEqual(await artifactNames(world, attempt.id), [...ALL, "checkpoint_copy.bin"].sort());
  }));

Deno.test("a recipe with a definition is verified for its kind", () =>
  withWorld(async (world) => {
    const attempt = await seedAttempt(world, "running");
    const config = new TextEncoder().encode('{"definition":{"kind":"rdf"}}');
    const [{ id }] = await world.sql<{ id: string }[]>`
      insert into app.recipe_revisions (project_id, structure_id, action, config, config_sha256, estimate, memory_budget_mib)
      select project_id, structure_id, 'analyze', ${config}, ${sha(config)}, estimate, memory_budget_mib
        from app.recipe_revisions where project_id = ${attempt.projectId} returning id`;
    await world.sql`update app.jobs set recipe_id = ${id} where project_id = ${attempt.projectId}`;
    // An `analyze` of kind `rdf` must bring rdf.bsar; these files do not.
    const result = await workerResult(world, { ...attempt, configSha256: sha(config) }, "succeeded");
    await commit(attempt.id, result, commitDeps(world));
    assert.deepEqual(await attemptRow(world, attempt.id), {
      state: "failed",
      validity: "invalid",
      error_code: "artifact_mismatch",
    });
    assert.deepEqual(await artifactNames(world, attempt.id), []);
  }));

Deno.test("linux: a full disk during the commit stores nothing and reports no success", () =>
  withWorld(async (world) => {
    const attempt = await seedAttempt(world, "running");
    // Larger than the whole 1 MiB file system at /small.
    const big = { path: "big.bin", kind: "probe_extra", bytes: new Uint8Array(2 << 20), dtype: "", shape: [], units: "" };
    const result = await workerResult(world, attempt, "succeeded", { files: [...probeFiles(), big] });
    const dataDir = await Deno.makeTempDir({ dir: "/small" });
    try {
      const deps = { ...commitDeps(world), config: { ...world.config, dataDir } };
      await assert.rejects(commit(attempt.id, result, deps), /os error 28/);
      assert.equal((await attemptRow(world, attempt.id)).state, "finalizing");
      assert.deepEqual(await artifactNames(world, attempt.id), []);
      await abandon(attempt.id, deps);
      assert.deepEqual(await attemptRow(world, attempt.id), {
        state: "failed",
        validity: "invalid",
        error_code: "commit_failed",
      });
    } finally {
      await Deno.remove(dataDir, { recursive: true });
    }
  }));

/** Makes `change` in a second transaction that commits only once `run` waits for the row it holds. */
async function movedUnder<T>(world: World, change: (tx: Tx) => Promise<unknown>, run: () => Promise<T>): Promise<T> {
  let release = () => {};
  const held = new Promise<void>((done) => release = done);
  let changed = () => {};
  const made = new Promise<void>((done) => changed = done);
  const other = world.sql.begin(async (tx) => {
    await change(tx);
    changed();
    await held;
  });
  await made;
  const running = run();
  await until("the commit to wait for the row", async () => {
    const [{ waiting }] = await world.sql<{ waiting: number }[]>`select count(*)::int as waiting from pg_stat_activity
      where datname = current_database() and wait_event_type = 'Lock'`;
    return waiting > 0;
  });
  release();
  await other;
  return await running;
}

Deno.test("a cancel that lands inside the commit transaction wins and keeps what a cancel keeps", () =>
  withWorld(async (world) => {
    for (const [manifest, damaged, names] of [[true, false, ALL], [false, false, []], [true, true, []]] as const) {
      const attempt = await seedAttempt(world, "running");
      const result = await workerResult(world, attempt, "failed", { manifest });
      if (damaged) await Deno.writeTextFile(`${result.outDir}/checkpoint.bin`, "abd");
      const done = await movedUnder(
        world,
        (tx) => cancelAttempt(tx, attempt.id),
        () => commit(attempt.id, result, commitDeps(world)),
      );
      assert.equal(done, "committed");
      assert.equal((await attemptRow(world, attempt.id)).state, "cancelled");
      assert.deepEqual(await artifactNames(world, attempt.id), names);
    }
  }));

Deno.test("an attempt ended by someone else inside the commit transaction stays as they left it", () =>
  withWorld(async (world) => {
    const attempt = await seedAttempt(world, "running");
    const result = await workerResult(world, attempt, "nonconverged");
    const done = await movedUnder(
      world,
      (tx) => tx`update app.attempts set state = 'interrupted', validity = 'invalid' where id = ${attempt.id}`,
      () => commit(attempt.id, result, commitDeps(world)),
    );
    assert.equal(done, "stale");
    assert.equal((await attemptRow(world, attempt.id)).state, "interrupted");
    assert.deepEqual(await artifactNames(world, attempt.id), []);
  }));
