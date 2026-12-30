import assert from "node:assert/strict";
import { startApi } from "../../../../tests/backend/helpers/api.ts";
import { makeWorld } from "../../../../tests/backend/helpers/world.ts";
import { drafts } from "./drafts.ts";

Deno.test("drafts use a row version and have a size limit", async () => {
  const world = await makeWorld(import.meta.url);
  const api = startApi(world, [drafts]);
  try {
    const [{ id }] = await world.sql<{ id: string }[]>`
      insert into app.projects (edition, name) values ('materials', 'd') returning id`;
    const path = `/api/v1/projects/${id}/draft`;
    const read = async () => await (await api.request(path)).json();
    const put = async (ifMatch: number, json: unknown) => {
      const response = await api.request(path, { method: "PUT", ifMatch, json });
      await response.body?.cancel();
      return response.status;
    };
    assert.deepEqual(await read(), { projectId: id, rowVersion: 0, updatedAt: null, structure: null, recipe: null });
    // Invalid drafts are stored as they are.
    assert.equal(await put(0, { structure: { half: true }, recipe: null }), 200);
    assert.deepEqual((await read()).structure, { half: true });
    const racing = await Promise.all([1, 2].map((n) => put(1, { structure: { n }, recipe: null })));
    assert.deepEqual(racing.sort(), [200, 409]);
    assert.equal((await read()).rowVersion, 2);

    // A small request whose jsonb text is over 16 MiB.
    const huge = { structure: { values: Array.from({ length: 60000 }, () => 1e300) }, recipe: null };
    assert.equal(await put(2, huge), 413);
    assert.equal((await read()).rowVersion, 2);
  } finally {
    await api.stop();
    await world.close();
  }
});
