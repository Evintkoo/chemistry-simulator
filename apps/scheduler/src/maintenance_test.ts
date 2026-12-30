import assert from "node:assert/strict";
import { objectPath } from "@bstudio/server-kit";
import { runOnce } from "./maintenance.ts";
import { makeWorld } from "../../../tests/backend/helpers/world.ts";
import { sha } from "./testdata/output.ts";

Deno.test("one run purges every due project, expires exports and then sweeps their files", async () => {
  const world = await makeWorld(import.meta.url);
  try {
    const bytes = (s: string) => new TextEncoder().encode(s);
    const one = await world.seedResult([{ name: "diagnostics.jsonl", bytes: bytes("one") }]);
    const two = await world.seedResult([{ name: "diagnostics.jsonl", bytes: bytes("two") }]);
    const kept = await world.seedResult([{ name: "diagnostics.jsonl", bytes: bytes("kept") }]);
    for (const p of [one, two]) {
      await world.sql`update app.projects set deleted_at = clock_timestamp(), purge_at = clock_timestamp() where id = ${p.projectId}`;
    }
    const zip = objectPath(world.dataDir, sha("zip"));
    await Deno.mkdir(zip.slice(0, zip.lastIndexOf("/")), { recursive: true });
    await Deno.writeTextFile(zip, "zip");
    await world.sql`insert into app.exports (attempt_ids, idempotency_key, request_sha256, state, sha256, expires_at)
      values (${[kept.attemptId]}::uuid[], 'export-key-1', 'x', 'succeeded', ${sha("zip")}, clock_timestamp())`;
    await runOnce({ sql: world.sql, config: world.config, log: world.log });
    const projects = await world.sql<{ id: string }[]>`select id from app.projects`;
    assert.deepEqual(projects.map((p) => p.id), [kept.projectId]);
    for (const [content, stays] of [["one", false], ["two", false], ["zip", false], ["kept", true]] as const) {
      const present = await Deno.stat(objectPath(world.dataDir, sha(content))).then(() => true, () => false);
      assert.equal(present, stays, content);
    }
  } finally {
    await world.close();
  }
});
