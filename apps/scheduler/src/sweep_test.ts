import assert from "node:assert/strict";
import { lockStoreShared, objectPath } from "@bstudio/server-kit";
import { commit } from "./commit.ts";
import { prune, sweep } from "./sweep.ts";
import { assertEvent } from "../../../tests/backend/helpers/logs.ts";
import { makeWorld, type World } from "../../../tests/backend/helpers/world.ts";
import { commitDeps, seedAttempt, sha, workerResult } from "./testdata/output.ts";

async function withWorld(run: (world: World) => Promise<void>): Promise<void> {
  const world = await makeWorld(import.meta.url);
  try {
    await run(world);
  } finally {
    await world.close();
  }
}

const text = (s: string) => new TextEncoder().encode(s);

async function put(path: string, content: string): Promise<string> {
  await Deno.mkdir(path.slice(0, path.lastIndexOf("/")), { recursive: true });
  await Deno.writeTextFile(path, content);
  return path;
}

async function files(dir: string, prefix = ""): Promise<string[]> {
  const found: string[] = [];
  for await (const e of Deno.readDir(`${dir}/${prefix}`)) {
    if (e.isDirectory) found.push(...await files(dir, `${prefix}${e.name}/`));
    else found.push(prefix + e.name);
  }
  return found.sort();
}

const object = (digest: string) => `objects/${digest.slice(0, 2)}/${digest}`;

Deno.test("exactly the unreferenced objects, temporary files and old imports go", () =>
  withWorld(async (world) => {
    const run = await world.seedResult([{ name: "diagnostics.jsonl", bytes: text("artifact") }]);
    const original = sha("original");
    const zip = sha("zip");
    await put(objectPath(world.dataDir, original), "original");
    await put(objectPath(world.dataDir, zip), "zip");
    await put(objectPath(world.dataDir, sha("orphan")), "orphan");
    await world.sql`insert into app.structure_revisions (project_id, sha256, canonical, atom_count, units, original_sha256)
      values (${run.projectId}, ${original}, ${text("{}")}, 1, 'lj_reduced', ${original})`;
    await world.sql`insert into app.exports (attempt_ids, idempotency_key, request_sha256, state, sha256)
      values (${[run.attemptId]}::uuid[], 'export-key-1', 'x', 'succeeded', ${zip})`;
    await put(`${world.dataDir}/tmp/half`, "half");
    const now = new Date();
    for (const [name, minutes] of [["young", 23 * 60 + 59], ["old", 24 * 60 + 1]] as const) {
      const path = await put(`${world.dataDir}/imports/${run.projectId}/${name}`, name);
      const at = new Date(now.getTime() - minutes * 60_000);
      await Deno.utime(path, at, at);
    }
    assert.equal(await sweep(world.sql, world.dataDir, now, world.log), 3);
    assert.deepEqual(
      await files(world.dataDir),
      [
        "engines.json",
        `imports/${run.projectId}/young`,
        object(sha("artifact")),
        object(original),
        object(zip),
      ].sort(),
    );
    assertEvent(world.lines, "sweep_removed", { count: 3, bytes: "orphan".length + "half".length + "old".length });
  }));

Deno.test("a writer holding the store makes the round skip", () =>
  withWorld(async (world) => {
    const orphan = await put(objectPath(world.dataDir, sha("orphan")), "orphan");
    await world.sql.begin(async (tx) => {
      await lockStoreShared(tx);
      assert.equal(await sweep(world.sql, world.dataDir, new Date()), 0);
      assert.ok((await Deno.stat(orphan)).isFile);
    });
    assert.equal(await sweep(world.sql, world.dataDir, new Date()), 1);
  }));

Deno.test("sweeping through 200 commits loses no referenced file", () =>
  withWorld(async (world) => {
    let running = true;
    let removed = 0;
    let planted = 0;
    const sweeping = (async () => {
      while (running) {
        await put(objectPath(world.dataDir, sha(`orphan ${planted}`)), `orphan ${planted++}`);
        removed += await sweep(world.sql, world.dataDir, new Date());
        await new Promise((done) => setTimeout(done, 5));
      }
    })();
    try {
      for (let i = 0; i < 200; i++) {
        const attempt = await seedAttempt(world, "running");
        const result = await workerResult(world, attempt, "succeeded", {
          files: [{ path: "diagnostics.jsonl", kind: "diagnostics", bytes: text(`${i % 7}`), dtype: "", shape: [], units: "" }],
        });
        assert.equal(await commit(attempt.id, result, commitDeps(world)), "committed");
      }
    } finally {
      running = false;
      await sweeping;
    }
    assert.ok(removed > 0, "no round ran");
    await sweep(world.sql, world.dataDir, new Date());
    const rows = await world.sql<{ sha256: string }[]>`select distinct sha256 from app.artifacts`;
    assert.deepEqual(
      (await files(world.dataDir)).filter((f) => f.startsWith("objects/")),
      rows.map((r) => object(r.sha256)).sort(),
    );
  }));

Deno.test("a file that is gone when its turn comes is passed over; any other failure is not", async () => {
  const dir = await Deno.makeTempDir();
  try {
    await Deno.writeTextFile(`${dir}/a`, "a");
    const removed = { count: 0, bytes: 0 };
    // Its owner removes it between the look and the removal.
    await prune(dir, (name) => (Deno.removeSync(`${dir}/${name}`), true), removed);
    assert.deepEqual(removed, { count: 0, bytes: 0 });
    await Deno.writeTextFile(`${dir}/b`, "b");
    await assert.rejects(prune(dir, () => {
      throw new Error("refused");
    }, removed), /refused/);
    await assert.rejects(prune(`${dir}/b`, () => true, removed), (e) => !(e instanceof Deno.errors.NotFound));
  } finally {
    await Deno.remove(dir, { recursive: true });
  }
});
