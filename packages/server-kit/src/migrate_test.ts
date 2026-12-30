/// <reference lib="deno.ns" />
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
