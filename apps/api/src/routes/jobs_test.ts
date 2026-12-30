import assert from "node:assert/strict";
import { startApi } from "../../../../tests/backend/helpers/api.ts";
import { assertEvent } from "../../../../tests/backend/helpers/logs.ts";
import { makeWorld, type Seeded } from "../../../../tests/backend/helpers/world.ts";
import { jobs } from "./jobs.ts";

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
