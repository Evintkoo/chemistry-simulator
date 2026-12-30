import assert from "node:assert/strict";
import { purgeOne } from "./purge.ts";
import { assertEvent } from "../../../tests/backend/helpers/logs.ts";
import { makeWorld, type World } from "../../../tests/backend/helpers/world.ts";

async function withWorld(run: (world: World) => Promise<void>): Promise<void> {
  const world = await makeWorld(import.meta.url);
  try {
    await run(world);
  } finally {
    await world.close();
  }
}

const bytes = new TextEncoder().encode("shared");
const remove = (world: World, project: string, hours: number) =>
  world.sql`update app.projects set deleted_at = clock_timestamp(), purge_at = clock_timestamp() + make_interval(hours => ${hours}) where id = ${project}`;

async function count(world: World, table: string): Promise<number> {
  const [{ n }] = await world.sql<{ n: number }[]>`select count(*)::int as n from ${world.sql("app." + table)}`;
  return n;
}

async function child(world: World, project: string, attempt: string) {
  await world.sql`insert into app.comparisons (attempt_ids, result) values (${[attempt]}::uuid[], '{}')`;
  await world.sql`insert into app.exports (attempt_ids, idempotency_key, request_sha256) values (${[attempt]}::uuid[], ${crypto.randomUUID()}, 'x')`;
  await world.sql`insert into app.studies (project_id, kind, plan, idempotency_key, request_sha256) values (${project}, 'sweep', '{}', ${crypto.randomUUID()}, 'x')`;
  await world.sql`insert into app.drafts (project_id, body) values (${project}, '{}')`;
}

Deno.test("only a due project is purged, with every child, and others keep theirs", () =>
  withWorld(async (world) => {
    const gone = await world.seedResult([{ name: "diagnostics.jsonl", bytes }]);
    const kept = await world.seedResult([{ name: "diagnostics.jsonl", bytes }]);
    await child(world, gone.projectId, gone.attemptId);
    await child(world, kept.projectId, kept.attemptId);
    assert.equal(await purgeOne(world.sql), false);
    await remove(world, gone.projectId, 1);
    assert.equal(await purgeOne(world.sql), false);
    await remove(world, gone.projectId, -1);
    assert.equal(await purgeOne(world.sql, world.log), true);
    assert.equal(await purgeOne(world.sql), false);
    assertEvent(world.lines, "project_purged", { project_id: gone.projectId });
    for (const table of ["projects", "structure_revisions", "recipe_revisions", "jobs", "attempts", "events",
      "artifacts", "studies", "comparisons", "exports", "drafts"]) {
      assert.equal(await count(world, table), 1, table);
    }
    const [{ n }] = await world.sql<{ n: number }[]>`
      select count(*)::int as n from app.artifacts where attempt_id = ${kept.attemptId}`;
    assert.equal(n, 1);
  }));

Deno.test("two due projects need two calls and a live attempt blocks", () =>
  withWorld(async (world) => {
    const one = await world.seedResult([]);
    const two = await world.seedResult([]);
    const live = await world.seedResult([], { state: "running" });
    for (const p of [one, two, live]) await remove(world, p.projectId, -1);
    assert.equal(await purgeOne(world.sql), true);
    assert.equal(await purgeOne(world.sql), true);
    assert.equal(await purgeOne(world.sql), false);
    assert.equal(await count(world, "projects"), 1);
  }));

Deno.test("the purge setting does not outlive its transaction", () =>
  withWorld(async (world) => {
    const gone = await world.seedProbeRecipe();
    const kept = await world.seedProbeRecipe();
    await remove(world, gone.projectId, -1);
    const { connect } = await import("@bstudio/server-kit");
    const single = connect(world.databaseUrl, { max: 1 });
    try {
      assert.equal(await purgeOne(single), true);
      await assert.rejects(
        single`delete from app.recipe_revisions where id = ${kept.recipeId}`,
        (e: { code?: string }) => e.code === "55000",
      );
    } finally {
      await single.end();
    }
  }));

async function waiting(world: World): Promise<void> {
  for (let i = 0; i < 200; i++) {
    const [{ n }] = await world.sql<{ n: number }[]>`select count(*)::int as n from pg_stat_activity
      where datname = current_database() and wait_event_type = 'Lock'`;
    if (n > 0) return;
    await new Promise((done) => setTimeout(done, 10));
  }
  assert.fail("nothing is waiting for a lock");
}

Deno.test("a restore not yet committed makes the purge skip; a purge under way makes restore wait and miss", () =>
  withWorld(async (world) => {
    const p = await world.seedProbeRecipe();
    await remove(world, p.projectId, -1);
    const restoring = await world.sql.reserve();
    await restoring`begin`;
    await restoring`update app.projects set deleted_at = null, purge_at = null where id = ${p.projectId}`;
    const skipping = purgeOne(world.sql); // waits for the row, then finds it restored
    await waiting(world);
    await restoring`commit`;
    assert.equal(await skipping, false);
    assert.equal(await count(world, "projects"), 1);

    await remove(world, p.projectId, -1);
    await restoring`begin`;
    await restoring`select 1 from app.recipe_revisions where id = ${p.recipeId} for update`;
    const purging = purgeOne(world.sql);
    await waiting(world);
    const restore = world.sql`update app.projects set deleted_at = null, purge_at = null
      where id = ${p.projectId} and deleted_at is not null and purge_at > clock_timestamp() returning id`.execute();
    await restoring`commit`;
    restoring.release();
    assert.equal(await purging, true);
    assert.equal((await restore).length, 0);
  }));
