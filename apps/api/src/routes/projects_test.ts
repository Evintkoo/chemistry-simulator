import assert from "node:assert/strict";
import { startApi } from "../../../../tests/backend/helpers/api.ts";
import { makeWorld } from "../../../../tests/backend/helpers/world.ts";
import { drafts } from "./drafts.ts";
import { jobs } from "./jobs.ts";
import { decodeCursor, encodeCursor, projects } from "./projects.ts";

Deno.test("cursor keeps microseconds and refuses garbage", () => {
  const at = "2026-12-30 10:11:12.123456+00";
  const id = "0190a0b0-0000-7000-8000-000000000001";
  assert.deepEqual(decodeCursor(encodeCursor(at, id)), { at, id });
  for (const bad of ["x", "!!", btoa("a|b"), btoa(`${at}|nope`)]) {
    assert.throws(() => decodeCursor(bad), /cursor/, bad);
  }
});

Deno.test("create, rename, page, filter, duplicate, delete and restore", async () => {
  const world = await makeWorld(import.meta.url);
  const api = startApi(world, [projects, drafts, jobs]);
  const call = async (path: string, init: Parameters<typeof api.request>[1] = {}) => {
    const response = await api.request(`/api/v1${path}`, init);
    const text = await response.text();
    return { status: response.status, etag: response.headers.get("ETag"), body: text === "" ? null : JSON.parse(text) };
  };
  const create = (name: string, extra: Record<string, unknown> = {}) =>
    call("/projects", { method: "POST", json: { name, edition: "materials", ...extra } });
  try {
    const made = await create("Argon");
    assert.equal(made.status, 201);
    assert.equal(made.etag, "1");
    const id = made.body.id;
    assert.equal((await create("x".repeat(200))).status, 201);
    assert.equal((await create("x".repeat(201))).status, 400);

    const renamed = await call(`/projects/${id}`, { method: "PATCH", ifMatch: 1, json: { name: "Neon" } });
    assert.equal(renamed.status, 200);
    assert.equal(renamed.body.name, "Neon");
    const stale = await call(`/projects/${id}`, { method: "PATCH", ifMatch: 1, json: { name: "Xenon" } });
    assert.equal(stale.status, 409);
    const racing = await Promise.all(
      ["a", "b"].map((name) => call(`/projects/${id}`, { method: "PATCH", ifMatch: 2, json: { name } })),
    );
    assert.deepEqual(racing.map((r) => r.status).sort(), [200, 409]);

    // 101 rows with one created_at page without a gap or a repeat.
    await world.reset();
    await world.sql`insert into app.projects (edition, name, created_at)
      select 'materials', 'p' || n, '2026-12-30 10:00:00.123456+00' from generate_series(1, 101) n`;
    const first = await call("/projects?limit=100");
    assert.equal(first.body.items.length, 100);
    const second = await call(`/projects?limit=100&cursor=${encodeURIComponent(first.body.nextCursor)}`);
    assert.equal(second.body.items.length, 1);
    assert.equal(second.body.nextCursor, null);
    const ids = new Set([...first.body.items, ...second.body.items].map((p: { id: string }) => p.id));
    assert.equal(ids.size, 101);
    assert.equal((await call("/projects?limit=101")).status, 400);
    assert.equal((await call("/projects?q=P101&limit=100")).body.items.length, 1);

    // Duplicate copies structures with parents and only recipes without inputs.
    const source = await world.seedProbeRecipe({ edition: "materials" });
    await world.sql`insert into app.structure_revisions (project_id, parent_id, sha256, canonical, atom_count, units)
      select project_id, id, sha256, canonical, atom_count, units from app.structure_revisions where id = ${source.structureId}`;
    await world.sql`insert into app.recipe_revisions (project_id, structure_id, action, config, config_sha256, inputs, estimate, memory_budget_mib)
      select project_id, structure_id, action, config, config_sha256, '[{"name":"run"}]'::jsonb, estimate, memory_budget_mib
        from app.recipe_revisions where id = ${source.recipeId}`;
    const copy = await create("copy", { duplicateOf: source.projectId });
    assert.equal(copy.status, 201);
    assert.equal(copy.body.structures.length, 2);
    assert.equal(copy.body.recipes.length, 1);
    const [child] = copy.body.structures.filter((s: { parentId: string | null }) => s.parentId !== null);
    assert.ok(copy.body.structures.some((s: { id: string }) => s.id === child.parentId));
    assert.equal((await create("q", { edition: "quantum", duplicateOf: source.projectId })).status, 400);

    // Archived projects refuse writes to their children.
    const archived = await call(`/projects/${copy.body.id}`, { method: "PATCH", ifMatch: 1, json: { archived: true } });
    assert.ok(archived.body.archivedAt);
    assert.equal((await call("/projects?archived=true")).body.items.length, 1);
    const write = await call(`/projects/${copy.body.id}/draft`, {
      method: "PUT",
      ifMatch: 0,
      json: { structure: null, recipe: null },
    });
    assert.equal(write.status, 409);
    const submit = await call(`/projects/${copy.body.id}/jobs`, {
      method: "POST",
      key: "archived-submit",
      json: { recipeId: copy.body.recipes[0].id },
    });
    assert.equal(submit.status, 409);

    // Delete hides the project and its attempts and cancels live work.
    const queued = await call(`/projects/${source.projectId}/jobs`, {
      method: "POST",
      key: "delete-me-1",
      json: { recipeId: source.recipeId },
    });
    assert.equal(queued.status, 202);
    assert.equal((await call(`/projects/${source.projectId}`, { method: "DELETE" })).status, 204);
    assert.equal((await call(`/projects/${source.projectId}`)).status, 404);
    assert.equal((await call(`/attempts/${queued.body.attempt.id}`)).status, 404);
    const [{ state }] = await world.sql<{ state: string }[]>`
      select state from app.attempts where id = ${queued.body.attempt.id}`;
    assert.equal(state, "cancelled");
    assert.equal((await call("/projects?deleted=true")).body.items.length, 1);

    assert.equal((await call(`/projects/${source.projectId}/restore`, { method: "POST" })).status, 200);
    assert.equal((await call(`/projects/${source.projectId}`)).status, 200);
    await call(`/projects/${source.projectId}`, { method: "DELETE" });
    await world.sql`update app.projects set purge_at = clock_timestamp() - interval '1 second' where id = ${source.projectId}`;
    assert.equal((await call(`/projects/${source.projectId}/restore`, { method: "POST" })).status, 409);
  } finally {
    await api.stop();
    await world.close();
  }
});

Deno.test("filters, refusals and studies of a project", async () => {
  const world = await makeWorld(import.meta.url);
  const api = startApi(world, [projects]);
  const call = async (path: string, init: Parameters<typeof api.request>[1] = {}) => {
    const response = await api.request(`/api/v1/projects${path}`, init);
    return { status: response.status, body: await response.json() };
  };
  const names = async (query: string) => (await call(`?${query}`)).body.items.map((p: { name: string }) => p.name);
  try {
    const make = async (name: string, edition: string) =>
      (await call("", { method: "POST", json: { name, edition } })).body;
    const a = await make("a", "materials");
    const b = await make("b", "quantum");
    await call(`/${b.id}`, { method: "PATCH", ifMatch: 1, json: { archived: true } });
    assert.deepEqual(await names("edition=quantum"), ["b"]);
    assert.deepEqual(await names("archived=true"), ["b"]);
    assert.deepEqual(await names("archived=false"), ["a"]);
    assert.equal((await call("?archived=yes")).status, 400);
    assert.equal((await call("?edition=alchemy")).status, 400);
    const duplicate = (duplicateOf: string) =>
      call("", { method: "POST", json: { name: "c", edition: "materials", duplicateOf } });
    assert.equal((await duplicate("x")).status, 404);
    assert.equal((await duplicate(crypto.randomUUID())).status, 404);
    assert.equal((await call(`/${crypto.randomUUID()}`)).status, 404);
    const stale = await call(`/${a.id}`, { method: "PATCH", ifMatch: 9, json: { name: "other" } });
    assert.equal(stale.status, 409);

    await world.sql`insert into app.studies (project_id, kind, plan, idempotency_key, request_sha256)
      values (${a.id}, 'sweep', '{}', 'study-of-a', 'x')`;
    assert.deepEqual((await call(`/${a.id}`)).body.studies.map((s: { kind: string }) => s.kind), ["sweep"]);
  } finally {
    await api.stop();
    await world.close();
  }
});
