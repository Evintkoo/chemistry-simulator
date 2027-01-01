import assert from "node:assert/strict";
import { startApi } from "../../../../tests/backend/helpers/api.ts";
import { assertEvent } from "../../../../tests/backend/helpers/logs.ts";
import { makeWorld, type Seeded } from "../../../../tests/backend/helpers/world.ts";
import { jobs, latestSnapshot } from "./jobs.ts";

Deno.test("submit, retry, resume and cancel", async () => {
  const world = await makeWorld(import.meta.url);
  const api = startApi(world, [jobs]);
  const call = async (path: string, init: Parameters<typeof api.request>[1] = {}) => {
    const response = await api.request(`/api/v1${path}`, init);
    return { status: response.status, body: await response.json() };
  };
  const submit = (r: Seeded, key?: string, recipeId = r.recipeId) =>
    call(`/projects/${r.projectId}/jobs`, { method: "POST", key, json: { recipeId } });
  const again = (kind: "retry" | "resume", attemptId: string, key: string) =>
    call(`/attempts/${attemptId}/${kind}`, { method: "POST", key });
  const rows = async () => (await world.sql<{ n: number }[]>`select count(*)::int as n from app.jobs`)[0].n;
  try {
    const seeded = await world.seedProbeRecipe();
    const other = await world.seedProbeRecipe({ projectId: seeded.projectId });

    // One key, one job.
    const same = await Promise.all(Array.from({ length: 20 }, () => submit(seeded, "key-one-1")));
    assert.ok(same.every((r) => r.status === 202));
    assert.equal(new Set(same.map((r) => r.body.jobId)).size, 1);
    assert.equal(await rows(), 1);
    assertEvent(world.lines, "job_submitted", { edition: "materials", action: "probe" });
    assert.equal((await submit(seeded, "key-one-1", other.recipeId)).status, 409);
    for (const [key, status] of [["k".repeat(8), 202], ["k".repeat(128), 202], ["k".repeat(7), 400], ["k".repeat(129), 400], [undefined, 400]] as const) {
      assert.equal((await submit(seeded, key)).status, status, `${key?.length}`);
    }

    await world.sql`update app.projects set name = 'renamed'`;
    const [first] = same;
    assert.equal((await call(`/attempts/${first.body.attempt.id}`)).body.projectName, "renamed");
    assert.equal(first.body.attempt.phase, "queued");
    assert.equal(first.body.attempt.seq, 1);

    // Retry rules.
    await world.reset();
    const run = await world.seedResult([], { state: "failed" });
    const two = await Promise.all([again("retry", run.attemptId, "retry-same"), again("retry", run.attemptId, "retry-same")]);
    assert.deepEqual(two.map((r) => r.status), [202, 202]);
    assert.equal(two[0].body.attempt.id, two[1].body.attempt.id);
    assert.equal(two[0].body.attempt.attemptNo, 2);
    assert.equal((await again("retry", run.attemptId, "retry-other")).status, 409);
    assert.equal((await again("resume", run.attemptId, "retry-same")).status, 409);
    const done = await world.seedResult([]);
    assert.equal((await again("retry", done.attemptId, "retry-done")).status, 409);

    // Resume needs a cancelled materials run with a checkpoint.
    for (const o of [{ state: "failed" }, { state: "interrupted" }, { state: "cancelled" }, { state: "cancelled", edition: "quantum" as const }]) {
      const source = await world.seedResult([], o);
      const refused = await again("resume", source.attemptId, `resume-${crypto.randomUUID()}`);
      assert.equal(refused.status, 422);
      assert.equal(refused.body.code, "unsupported");
    }
    const stopped = await world.seedResult(
      [{ name: "checkpoint.bin", bytes: new TextEncoder().encode("state") }],
      { state: "cancelled" },
    );
    const resumed = await again("resume", stopped.attemptId, "resume-good");
    assert.equal(resumed.status, 202);
    assert.equal(resumed.body.attempt.resumeOf, stopped.attemptId);

    // Cancel: queued ends at once, finalizing is refused.
    const cancelled = await call(`/attempts/${resumed.body.attempt.id}/cancel`, { method: "POST" });
    assert.equal(cancelled.status, 202);
    assert.equal(cancelled.body.state, "cancelled");
    const last = await world.seedResult([], { state: "finalizing" });
    assert.equal((await call(`/attempts/${last.attemptId}/cancel`, { method: "POST" })).status, 409);

    // Archived: a new key is refused, an earlier one still answers.
    await world.sql`update app.projects set archived_at = clock_timestamp() where id = ${run.projectId}`;
    assert.equal((await again("retry", run.attemptId, "retry-same")).status, 202);
    assert.equal((await again("retry", run.attemptId, "retry-fresh")).status, 409);
    await world.sql`update app.projects set deleted_at = clock_timestamp(), purge_at = clock_timestamp() where id = ${run.projectId}`;
    assert.equal((await again("retry", run.attemptId, "retry-gone")).status, 404);

    // The queue holds 64.
    await world.reset();
    const full = await world.seedProbeRecipe();
    const fill = async (n: number) => {
      for (let i = 0; i < n; i++) assert.equal((await submit(full, `fill-${i}-${n}-xxxx`)).status, 202);
    };
    await fill(63);
    const holder = await world.sql.reserve();
    await holder`begin`;
    await holder`select pg_advisory_xact_lock(42001, 2)`;
    const pair = [submit(full, "last-slot-a"), submit(full, "last-slot-b")];
    for (;;) {
      const [{ waiting }] = await world.sql<{ waiting: number }[]>`
        select count(*)::int as waiting from pg_locks where locktype = 'advisory' and classid = 42001 and objid = 2 and not granted`;
      if (waiting === 2) break;
      await new Promise((r) => setTimeout(r, 10));
    }
    await holder`commit`;
    holder.release();
    const answers = await Promise.all(pair);
    assert.deepEqual(answers.map((r) => r.status).sort(), [202, 429]);
    const over = answers.find((r) => r.status === 429)!;
    assert.equal(over.body.code, "queue_full");
    assert.equal(over.body.issues[0].code, "queue_length");
    assertEvent(world.lines, "submit_refused", { limit: "queue_length" });
    assert.equal((await submit(full, "fill-0-63-xxxx")).status, 202);

    // Disk: the estimate must leave 2 GiB free.
    await world.reset();
    const big = await world.seedProbeRecipe({ outputBytes: 2 ** 50 });
    const refused = await submit(big, "disk-too-small");
    assert.equal(refused.status, 429);
    assert.equal(refused.body.issues[0].code, "disk_low");

    const list = await call("/jobs?edition=materials");
    assert.equal(list.status, 200);
    assert.deepEqual(list.body, { items: [], nextCursor: null });
  } finally {
    await api.stop();
    await world.close();
  }
});

Deno.test("progress, lists with filters and pages, and what is not there", async () => {
  const world = await makeWorld(import.meta.url);
  const api = startApi(world, [jobs]);
  const call = async (path: string, init: Parameters<typeof api.request>[1] = {}) => {
    const response = await api.request(`/api/v1${path}`, init);
    return { status: response.status, body: await response.json() };
  };
  try {
    const run = await world.seedResult([], { state: "running" });
    await world.sql`update app.attempts set started_at = clock_timestamp() where id = ${run.attemptId}`;
    await world.sql`insert into app.events (attempt_id, seq, kind, body)
      values (${run.attemptId}, 2, 'metrics', ${world.sql.json({ step: 3, total: 9 })}::jsonb)`;
    const got = (await call(`/attempts/${run.attemptId}`)).body;
    assert.deepEqual(got.progress, { step: 3, total: 9 });
    assert.match(got.startedAt, /^\d{4}-/);

    const missing = crypto.randomUUID();
    assert.equal((await call(`/attempts/${missing}`)).status, 404);
    assert.equal((await call(`/attempts/${missing}/cancel`, { method: "POST" })).status, 404);
    assert.equal((await call(`/attempts/${missing}/retry`, { method: "POST", key: "retry-gone" })).status, 404);
    const submit = (recipeId: string) =>
      call(`/projects/${run.projectId}/jobs`, { method: "POST", key: "submit-gone", json: { recipeId } });
    assert.equal((await submit("x")).status, 404);
    assert.equal((await submit(missing)).status, 404);

    for (let i = 0; i < 50; i++) await world.seedResult([], { projectId: run.projectId });
    const first = (await call("/jobs")).body;
    assert.equal(first.items.length, 50);
    const second = (await call(`/jobs?cursor=${encodeURIComponent(first.nextCursor)}`)).body;
    assert.equal(second.items.length, 1);
    assert.equal(second.nextCursor, null);
    const query = `state=running&edition=materials&projectId=${run.projectId}`;
    assert.deepEqual((await call(`/jobs?${query}`)).body.items.map((i: { jobId: string }) => i.jobId), [run.jobId]);
    assert.equal((await call(`/jobs?studyId=${missing}`)).body.items.length, 0);
    assert.equal((await call("/jobs?projectId=x")).status, 400);
    assert.equal((await call("/jobs?cursor=%25")).status, 400);
    assert.equal((await call(`/jobs?cursor=${btoa(`2000-99-99 00:00:00+00|${missing}`)}`)).status, 400);

    await Deno.remove(`${world.dataDir}/engines.json`);
    assert.equal((await submit(missing)).status, 503);
  } finally {
    await api.stop();
    await world.close();
  }
});

Deno.test("a job that is not there has no latest attempt, and a live folder that cannot be written leaves an ordinary run", async () => {
  const world = await makeWorld(import.meta.url);
  const api = startApi(world, [jobs]);
  try {
    await assert.rejects(latestSnapshot(world.sql, crypto.randomUUID()), /job not found/);
    await world.writeEngines(world.engines.map((e) => ({ ...e, features: [...e.features, "live"] })));
    // A file where the folder belongs: the control file cannot be written.
    await Deno.writeTextFile(`${world.dataDir}/live`, "");
    const { projectId, recipeId } = await world.seedProbeRecipe({ action: "md" });
    const response = await api.request(`/api/v1/projects/${projectId}/jobs`, {
      method: "POST",
      key: crypto.randomUUID(),
      json: { recipeId, live: true },
    });
    assert.equal(response.status, 202);
    assert.equal((await response.json()).attempt.state, "queued");
    assertEvent(world.lines, "internal_error");
  } finally {
    await api.stop();
    await world.close();
  }
});

Deno.test("an edition no engine is registered for has nothing to be unverified", async () => {
  const world = await makeWorld(import.meta.url);
  const api = startApi(world, [jobs]);
  try {
    await world.writeEngines(world.engines.filter((e) => e.edition === "materials"));
    const { projectId, recipeId } = await world.seedProbeRecipe({ edition: "quantum", action: "scf" });
    const response = await api.request(`/api/v1/projects/${projectId}/jobs`, {
      method: "POST",
      key: crypto.randomUUID(),
      json: { recipeId },
    });
    assert.equal(response.status, 202);
    await response.body?.cancel();
  } finally {
    await api.stop();
    await world.close();
  }
});
