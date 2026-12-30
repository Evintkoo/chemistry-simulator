/// <reference lib="deno.ns" />
import assert from "node:assert/strict";
import { makeWorld } from "../../../tests/backend/helpers/world.ts";
import { cancelAttempt } from "./attempts.ts";

Deno.test("cancel in each state", async () => {
  const world = await makeWorld(import.meta.url);
  const cancel = (id: string) => world.sql.begin((tx) => cancelAttempt(tx, id)) as Promise<Awaited<ReturnType<typeof cancelAttempt>>>;
  const events = async (id: string) =>
    (await world.sql<{ kind: string }[]>`select kind from app.events where attempt_id = ${id} and seq > 1 order by seq`)
      .map((e) => e.kind);
  try {
    const table = [
      ["queued", "cancelled", ["terminal"]],
      ["starting", "starting", []],
      ["running", "cancelling", ["phase"]],
      ["cancelling", "cancelling", []],
      ["finalizing", null, []],
      ["succeeded", null, []],
      ["failed", null, []],
    ] as const;
    for (const [state, after, kinds] of table) {
      const run = await world.seedResult([], { state });
      for (let repeat = 0; repeat < 2; repeat++) {
        const got = await cancel(run.attemptId);
        // A queued attempt is terminal after the first cancel.
        if (after === null || (state === "queued" && repeat === 1)) assert.ok(!got.ok && got.error.code === "conflict", state);
        else {
          assert.ok(got.ok, state);
          assert.equal(got.value, after);
        }
      }
      assert.deepEqual(await events(run.attemptId), kinds, state);
      const [row] = await world.sql`select cancel_requested_at from app.attempts where id = ${run.attemptId}`;
      assert.equal(row.cancel_requested_at !== null, after !== null, state);
    }
  } finally {
    await world.close();
  }
});
