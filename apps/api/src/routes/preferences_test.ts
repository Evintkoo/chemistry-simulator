import assert from "node:assert/strict";
import { startApi } from "../../../../tests/backend/helpers/api.ts";
import { makeWorld } from "../../../../tests/backend/helpers/world.ts";
import { preferences } from "./preferences.ts";

Deno.test("preferences use a row version", async () => {
  const world = await makeWorld(import.meta.url);
  const api = startApi(world, [preferences]);
  const patch = (ifMatch: number | undefined, json: unknown) =>
    api.request("/api/v1/preferences", { method: "PATCH", ifMatch, json });
  const read = async () => await (await api.request("/api/v1/preferences")).json();
  try {
    const first = await api.request("/api/v1/preferences");
    assert.equal(first.headers.get("ETag"), "1");
    assert.deepEqual(await first.json(), { rowVersion: 1, theme: "system", numberFormat: "auto" });

    const changed = await patch(1, { theme: "dark" });
    assert.equal(changed.status, 200);
    assert.equal(changed.headers.get("ETag"), "2");
    assert.deepEqual(await changed.json(), { rowVersion: 2, theme: "dark", numberFormat: "auto" });

    for (const [version, status] of [[1, 409], [undefined, 400]] as const) {
      const stale = await patch(version, { theme: "light" });
      assert.equal(stale.status, status);
      await stale.body?.cancel();
    }
    assert.deepEqual(await read(), { rowVersion: 2, theme: "dark", numberFormat: "auto" });
  } finally {
    await api.stop();
    await world.close();
  }
});
