/// <reference lib="deno.ns" />
import type { LogEvent } from "./log.ts";
import assert from "node:assert/strict";
import { makeWorld, MIGRATIONS } from "../../../tests/backend/helpers/world.ts";
import { migrate, migrationsPresent } from "./migrate.ts";

Deno.test("migrations apply once, refuse changes and run safely together", async () => {
  const world = await makeWorld(import.meta.url, { migrate: false });
  try {
    assert.equal(await migrationsPresent(world.sql, MIGRATIONS), false);
    const together = await Promise.all([migrate(world.sql, MIGRATIONS), migrate(world.sql, MIGRATIONS)]);
    assert.ok(together.includes(0));
    assert.ok(together[0] + together[1] >= 1);
    assert.equal(await migrate(world.sql, MIGRATIONS), 0);
    assert.equal(await migrationsPresent(world.sql, MIGRATIONS), true);

    const changed = `${world.root}/changed`;
    await Deno.mkdir(changed);
    await Deno.writeTextFile(`${changed}/0100_schema.sql`, "select 1;");
    await assert.rejects(migrate(world.sql, changed), /applied migration 0100_schema\.sql has changed/);
    assert.equal(await migrationsPresent(world.sql, changed), false);
  } finally {
    await world.close();
  }
});

Deno.test("only numbered sql files are migrations, and each one applied is logged", async () => {
  const world = await makeWorld(import.meta.url, { migrate: false });
  try {
    const dir = `${world.root}/own`;
    await Deno.mkdir(dir);
    await Deno.writeTextFile(`${dir}/0001_one.sql`, "select 1;");
    await Deno.writeTextFile(`${dir}/notes.txt`, "not sql");
    const events: LogEvent[] = [];
    assert.equal(await migrate(world.sql, dir, (e) => events.push(e)), 1);
    assert.deepEqual(events.map((e) => e.event === "migration_applied" && e.version), ["1"]);
  } finally {
    await world.close();
  }
});
