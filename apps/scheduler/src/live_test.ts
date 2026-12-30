import assert from "node:assert/strict";
import {
  liveControlPath,
  liveDir,
  liveFramePath,
  liveStatePath,
  liveWatchedPath,
  writeLiveControl,
} from "@bstudio/server-kit";
import { cleanLive, effectiveControl, holdsClock, readFrame, startLive } from "./live.ts";
import { makeWorld } from "../../../tests/backend/helpers/world.ts";
import { seedAttempt } from "./testdata/output.ts";

const full = { paused: false, stepsPerSecond: 0 };

Deno.test("full speed after 10 s unwatched or 10 min paused, else the viewer's wish", () => {
  const paced = { paused: false, stepsPerSecond: 600 };
  const paused = { paused: true, stepsPerSecond: 600 };
  const now = 1_000_000_000;
  const table = [
    ["watched", paced, now - 9_999, now, paced],
    ["unwatched", paced, now - 10_000, now, full],
    ["paused", paused, now, now - 599_999, paused],
    ["paused too long", paused, now, now - 600_000, full],
    ["an old speed stays", paced, now, now - 3_600_000, paced],
    ["no readable wish", null, now, now, full],
  ] as const;
  for (const [name, wish, watchedAt, changedAt, expected] of table) {
    assert.deepEqual(effectiveControl(wish, { now, watchedAt, changedAt }), expected, name);
  }
});

Deno.test("the wall clock stops only while paused, or paced with the step still advancing", () => {
  const paused = { paused: true, stepsPerSecond: 600 };
  const paced = { paused: false, stepsPerSecond: 600 };
  const now = 1_000_000;
  const table = [
    ["paused", paused, -Infinity, true],
    ["paced, a step 9.999 s ago", paced, now - 9_999, true],
    ["paced, no step for 10 s", paced, now - 10_000, false],
    ["paced, no step yet", paced, -Infinity, false],
    ["full speed", full, now, false],
  ] as const;
  for (const [name, control, advancedAt, held] of table) assert.equal(holdsClock(control, advancedAt, now), held, name);
});

/** A whole frame of two atoms, seq as given. */
function frame(seq: number): Uint8Array {
  let header = JSON.stringify({ seq, kind: "atoms", step: seq, arrays: [{ name: "positions", shape: [2, 3] }] });
  while ((12 + header.length) % 8 !== 0) header += " ";
  const bytes = new Uint8Array(12 + header.length + 24);
  bytes.set(new TextEncoder().encode("BSLV"));
  new DataView(bytes.buffer).setUint32(4, 1, true);
  new DataView(bytes.buffer).setUint32(8, header.length, true);
  bytes.set(new TextEncoder().encode(header), 12);
  return bytes;
}

Deno.test("a frame is read only from a regular file of the worker's uid, never through a link", async () => {
  const dir = await Deno.makeTempDir();
  const uid = (await Deno.stat(dir)).uid!;
  const secret = await Deno.makeTempFile();
  try {
    await Deno.writeTextFile(secret, "secret");
    const path = `${dir}/frame.bin`;
    assert.equal(await readFrame(path, uid), null); // absent
    await Deno.writeFile(path, frame(1));
    assert.deepEqual(await readFrame(path, uid), frame(1));
    assert.equal(await readFrame(path, uid + 1), null); // another's file
    await Deno.writeFile(path, new Uint8Array(2 * 1024 * 1024 + 1));
    assert.equal(await readFrame(path, uid), null); // too large
    await Deno.remove(path);
    await Deno.symlink(secret, path);
    assert.equal(await readFrame(path, uid), null); // a link
    await Deno.remove(path);
    assert.ok((await new Deno.Command("mkfifo", { args: [path] }).output()).success);
    assert.equal(await readFrame(path, uid), null); // a pipe, without waiting for a writer
    await Deno.remove(path);
    await Deno.mkdir(path);
    assert.equal(await readFrame(path, uid), null);
  } finally {
    await Deno.remove(dir, { recursive: true });
    await Deno.remove(secret);
  }
});

const until = async (probe: () => Promise<boolean>) => {
  for (let i = 0; i < 300; i++) {
    if (await probe().catch(() => false)) return;
    await new Promise((done) => setTimeout(done, 10));
  }
  assert.fail("never happened");
};

Deno.test("startLive passes the control in, copies good frames out and says when the run is held", async () => {
  const root = await Deno.makeTempDir();
  const [dataDir, workerDir, inDir] = [`${root}/data`, `${root}/live`, `${root}/in`];
  for (const dir of [dataDir, workerDir, inDir]) await Deno.mkdir(dir);
  const uid = (await Deno.stat(root)).uid!;
  const told = () => Deno.readTextFile(`${inDir}/live.json`);
  const copied = () => Deno.readFile(liveFramePath(dataDir, "a"));
  try {
    await writeLiveControl(dataDir, "a", { paused: false, stepsPerSecond: 600 });
    const live = await startLive({ dataDir, attemptId: "a", uid, liveDir: workerDir, inDir });
    // Before the worker starts, and before anyone watches: a new run has 10 s of grace.
    assert.equal(await told(), '{"v":1,"paused":false,"steps_per_second":600}');
    assert.equal(live.held(), false); // paced, but no step seen: the clock runs
    const inForce = () => Deno.readTextFile(liveStatePath(dataDir, "a"));
    assert.equal(await inForce(), '{"v":1,"paused":false,"steps_per_second":600}');

    await Deno.writeFile(`${workerDir}/frame.bin`, frame(1));
    await until(async () => live.held());
    await until(async () => (await copied()).length === frame(1).length);
    await Deno.writeFile(`${workerDir}/frame.bin`, frame(2).subarray(0, 20)); // half a frame is not passed on
    await new Promise((done) => setTimeout(done, 150));
    assert.deepEqual(await copied(), frame(1));

    await writeLiveControl(dataDir, "a", { paused: true, stepsPerSecond: 600 });
    await until(async () => (await told()) === '{"v":1,"paused":true,"steps_per_second":600}');
    assert.equal(live.held(), true);
    await writeLiveControl(dataDir, "a", full);
    await until(async () => (await told()) === '{"v":1,"paused":false,"steps_per_second":0}');
    assert.equal(live.held(), false);

    await Deno.writeFile(`${workerDir}/frame.bin`, frame(3));
    await live.stop(); // the last frame is copied
    assert.deepEqual(await copied(), frame(3));
  } finally {
    await Deno.remove(root, { recursive: true });
  }
});

Deno.test("cleanLive keeps the files of runs that are queued or going, and removes the rest", async () => {
  const world = await makeWorld(import.meta.url);
  try {
    const queued = await seedAttempt(world, "queued");
    const running = await seedAttempt(world, "running");
    const ended = await seedAttempt(world, "succeeded");
    const unknown = crypto.randomUUID();
    for (const id of [queued.id, running.id, ended.id, unknown]) {
      await writeLiveControl(world.dataDir, id, full);
    }
    await Deno.writeTextFile(liveWatchedPath(world.dataDir, ended.id), "");
    // What a scheduler killed between writing and renaming a frame leaves behind.
    await Deno.writeTextFile(`${liveFramePath(world.dataDir, ended.id)}.x.tmp`, "");
    await cleanLive(world.sql, world.dataDir);
    const left = () => [...Deno.readDirSync(liveDir(world.dataDir))].map((e) => e.name).sort();
    const named = (ids: string[]) => ids.map((id) => liveControlPath(world.dataDir, id).split("/").pop()!).sort();
    assert.deepEqual(left(), named([queued.id, running.id, unknown]));
    // A submit that never committed: gone after a minute.
    await cleanLive(world.sql, world.dataDir, new Date(Date.now() + 61_000));
    assert.deepEqual(left(), named([queued.id, running.id]));
  } finally {
    await world.close();
  }
});
