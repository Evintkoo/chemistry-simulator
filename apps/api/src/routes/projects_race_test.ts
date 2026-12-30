// FR-411: of two writers with the same row version one wins and the other is told, never a deadlock (503).
import assert from "node:assert/strict";
import { startApi } from "../../../../tests/backend/helpers/api.ts";
import { makeWorld } from "../../../../tests/backend/helpers/world.ts";
import { projects } from "./projects.ts";

Deno.test("simultaneous PATCHes of one project answer 200 and 409", async () => {
  const world = await makeWorld(import.meta.url);
  const api = startApi(world, [projects]);
  try {
    const [{ id }] = await world.sql<{ id: string }[]>`
      insert into app.projects (edition, name) values ('materials', 'r') returning id`;
    const patch = async (version: number, name: string) => {
      const response = await api.request(`/api/v1/projects/${id}`, { method: "PATCH", ifMatch: version, json: { name } });
      await response.body?.cancel();
      return response.status;
    };
    for (let round = 1; round <= 200; round++) {
      const got = await Promise.all([patch(round, "a"), patch(round, "b")]);
      assert.deepEqual(got.sort(), [200, 409], `round ${round}`);
    }
  } finally {
    await api.stop();
    await world.close();
  }
});
