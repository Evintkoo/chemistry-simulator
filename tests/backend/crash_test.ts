// H3: 100 seeded crashes of the real scheduler. Needs the Linux test image (tests/backend/run.py).
import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { objectPath } from "@bstudio/server-kit";
import { CRASH_POINTS, type CrashPoint } from "../../apps/scheduler/src/crash.ts";
import { sweep } from "../../apps/scheduler/src/sweep.ts";
import { allEnded, queueRun, states, until } from "./helpers/queue.ts";
import { makeWorld, REPO } from "./helpers/world.ts";

const TRIALS = 100;

/** mulberry32: the printed seed repeats a run. */
function random(seed: number): () => number {
  return () => {
    let t = seed += 0x6d2b79f5;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

async function objects(dir: string): Promise<string[]> {
  const found: string[] = [];
  for await (const prefix of Deno.readDir(`${dir}/objects`)) {
    for await (const e of Deno.readDir(`${dir}/objects/${prefix.name}`)) found.push(e.name);
  }
  return found.sort();
}

Deno.test("no crash gives a false success", async () => {
  const seed = Number(Deno.env.get("CRASH_SEED") ?? Date.now() % 1_000_000);
  console.log(`crash seed ${seed}`);
  const next = random(seed);
  // Every point at least 14 times, in a seeded order.
  const points: CrashPoint[] = Array.from({ length: TRIALS }, (_, i) => CRASH_POINTS[i % CRASH_POINTS.length]);
  for (let i = points.length - 1; i > 0; i--) {
    const j = Math.floor(next() * (i + 1));
    [points[i], points[j]] = [points[j], points[i]];
  }
  const world = await makeWorld(import.meta.url);
  const workDir = await Deno.makeTempDir({ dir: "/work" });
  const env = { BSTUDIO_WORK_DIR: workDir };
  try {
    for (const [trial, point] of points.entries()) {
      const hit = 1 + Math.floor(next() * 3);
      const label = `seed ${seed} trial ${trial} ${point}:${hit}`;
      await world.reset();
      const queued = [await queueRun(world), await queueRun(world), await queueRun(world)];
      const crashing = world.runScheduler({
        script: `${REPO}/tests/backend/crash-main.ts`,
        env: { ...env, CRASH_AT: `${point}:${hit}` },
      });
      assert.equal((await crashing.status).code, 137, label);
      const restarted = world.runScheduler({ env });
      // Recovery ends attempts before start-up is over: stopping it then would leave the capability probe's folder.
      await until(label, () => Promise.resolve(restarted.lines.some((l) => l.includes('"scheduler_started"'))));
      await until(label, allEnded(world));
      await restarted.stop();

      const ended = await states(world);
      const bad = queued.filter((id) => ended.get(id)!.state !== "succeeded");
      if (point === "C07") {
        assert.deepEqual(bad, [], label);
      } else {
        assert.equal(bad.length, 1, label);
        assert.deepEqual(ended.get(bad[0]), { state: "interrupted", code: "scheduler_restart" }, label);
      }
      const [{ jobs, attempts }] = await world.sql<{ jobs: number; attempts: number }[]>`
        select (select count(*)::int from app.jobs) as jobs, (select count(*)::int from app.attempts) as attempts`;
      assert.deepEqual([jobs, attempts], [3, 3], label);

      const rows = await world.sql<{ sha256: string; attempt_id: string }[]>`select sha256, attempt_id from app.artifacts`;
      for (const id of queued) {
        const count = rows.filter((r) => r.attempt_id === id).length;
        assert.equal(count, ended.get(id)!.state === "succeeded" ? 5 : 0, label);
      }
      for (const { sha256 } of rows) {
        const bytes = await Deno.readFile(objectPath(world.dataDir, sha256));
        assert.equal(createHash("sha256").update(bytes).digest("hex"), sha256, label);
      }
      assert.deepEqual([...Deno.readDirSync(workDir)].map((e) => e.name), [], label);
      await sweep(world.sql, world.dataDir, new Date());
      assert.deepEqual(await objects(world.dataDir), [...new Set(rows.map((r) => r.sha256))].sort(), label);
    }
  } finally {
    await world.close();
    await Deno.remove(workDir, { recursive: true });
  }
});
