/// <reference lib="deno.ns" />
import assert from "node:assert/strict";
import { makeWorld } from "../../../tests/backend/helpers/world.ts";
import { appendEvent } from "./events.ts";

Deno.test("seq has no gap under concurrency and nothing is written after a state change", async () => {
  const world = await makeWorld(import.meta.url);
  try {
    const run = await world.seedResult([], { state: "running" });
    await world.sql`delete from app.events`;
    await world.sql`update app.attempts set seq = 0`;
    const append = () =>
      world.sql.begin((tx) => appendEvent(tx, run.attemptId, ["running"], "warning", { type: "warning", code: "w" }));
    const got = await Promise.all(Array.from({ length: 1000 }, append)) as number[];
    assert.deepEqual(got.sort((a, b) => a - b), Array.from({ length: 1000 }, (_, i) => i + 1));
    await world.sql`update app.attempts set state = 'cancelling'`;
    assert.equal(await append(), null);
    const [{ n, seq }] = await world.sql`select (select count(*)::int from app.events) as n, seq from app.attempts`;
    assert.equal(n, 1000);
    assert.equal(seq, 1000);
  } finally {
    await world.close();
  }
});
