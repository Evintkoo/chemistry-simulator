import assert from "node:assert/strict";
import { liveControlPath, liveDir, liveFramePath, liveWatchedPath, parseControl } from "@bstudio/server-kit";
import { startApi } from "../../../../tests/backend/helpers/api.ts";
import { makeWorld, type World } from "../../../../tests/backend/helpers/world.ts";
import { jobs } from "./jobs.ts";
import { live, message } from "./live.ts";

/** A whole frame of two atoms, written by hand from L2. */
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

/** Reads the stream message by message; null when it has ended. */
function messages(response: Response) {
  const reader = response.body!.getReader();
  let buffer = new Uint8Array(0);
  return {
    async next(): Promise<Uint8Array | null> {
      for (;;) {
        if (buffer.length >= 4) {
          const length = new DataView(buffer.buffer, buffer.byteOffset).getUint32(0, true);
          if (buffer.length >= 4 + length) {
            const out = buffer.slice(4, 4 + length);
            buffer = buffer.slice(4 + length);
            return out;
          }
        }
        const { done, value } = await reader.read();
        if (done) return null;
        buffer = new Uint8Array([...buffer, ...value]);
      }
    },
    cancel: () => reader.cancel(),
  };
}

async function attempt(world: World, state: string, action = "probe") {
  const { recipeId, projectId } = await world.seedProbeRecipe({ action });
  const key = crypto.randomUUID();
  const [{ id: jobId }] = await world.sql<{ id: string }[]>`
    insert into app.jobs (project_id, recipe_id, idempotency_key, request_sha256) values (${projectId}, ${recipeId}, ${key}, ${key}) returning id`;
  const [{ id }] = await world.sql<{ id: string }[]>`
    insert into app.attempts (job_id, attempt_no, state, seq) values (${jobId}, 1, ${state}, 1) returning id`;
  return { id, projectId, recipeId };
}

async function withApi(run: (world: World, api: ReturnType<typeof startApi>) => Promise<void>): Promise<void> {
  const world = await makeWorld(import.meta.url);
  const api = startApi(world, [jobs, live], { liveHeartbeatMs: 100 });
  try {
    await run(world, api);
  } finally {
    await api.stop();
    await world.close();
  }
}

Deno.test("a message is a little-endian length and the bytes", () => {
  assert.deepEqual(message(new Uint8Array([7, 8])), new Uint8Array([2, 0, 0, 0, 7, 8]));
  assert.deepEqual(message(new Uint8Array(0)), new Uint8Array([0, 0, 0, 0]));
});

Deno.test("the stream waits, sends each new frame once, beats, counts as watching and ends with the run", () =>
  withApi(async (world, api) => {
    const { id } = await attempt(world, "queued");
    const stream = messages(await api.request(`/api/v1/attempts/${id}/live`));
    assert.deepEqual(await stream.next(), new Uint8Array(0)); // queued: heartbeats only
    assert.ok(Date.now() - (await Deno.stat(liveWatchedPath(world.dataDir, id))).mtime!.getTime() < 5000);
    const next = async () => {
      for (;;) {
        const bytes = await stream.next();
        if (bytes === null || bytes.length > 0) return bytes;
      }
    };
    await Deno.writeFile(liveFramePath(world.dataDir, id), frame(1));
    assert.deepEqual(await next(), frame(1));
    assert.deepEqual(await stream.next(), new Uint8Array(0)); // the same frame is not sent again
    await Deno.writeFile(liveFramePath(world.dataDir, id), frame(2));
    await world.sql`update app.attempts set state = 'cancelled' where id = ${id}`;
    assert.deepEqual(await next(), frame(2)); // the last one, then the end
    assert.equal(await next(), null);
  }));

Deno.test("at most 4 streams; a closed one frees its place", () =>
  withApi(async (world, api) => {
    const { id } = await attempt(world, "running");
    const open = [];
    for (let i = 0; i < 4; i++) open.push(messages(await api.request(`/api/v1/attempts/${id}/live`)));
    const fifth = await api.request(`/api/v1/attempts/${id}/live`);
    assert.equal(fifth.status, 429);
    await fifth.body?.cancel();
    await open.pop()!.cancel();
    let again = await api.request(`/api/v1/attempts/${id}/live`);
    for (let i = 0; i < 100 && again.status !== 200; i++) {
      await again.body?.cancel();
      await new Promise((done) => setTimeout(done, 20));
      again = await api.request(`/api/v1/attempts/${id}/live`);
    }
    assert.equal(again.status, 200);
    open.push(messages(again));
    for (const stream of open) await stream.cancel();
  }));

Deno.test("live-control writes the wish, refuses a final run, a bad body and an unknown attempt", () =>
  withApi(async (world, api) => {
    const running = await attempt(world, "running");
    const done = await attempt(world, "succeeded");
    const put = async (id: string, json: unknown) => {
      const response = await api.request(`/api/v1/attempts/${id}/live-control`, { method: "PUT", json });
      await response.body?.cancel();
      return response.status;
    };
    assert.equal(await put(running.id, { paused: true, stepsPerSecond: 30 }), 204);
    assert.deepEqual(parseControl(await Deno.readTextFile(liveControlPath(world.dataDir, running.id))), {
      paused: true,
      stepsPerSecond: 30,
    });
    assert.equal(await put(done.id, { paused: true, stepsPerSecond: 30 }), 409);
    assert.equal(await put(running.id, { paused: true, stepsPerSecond: 1000001 }), 400);
    assert.equal(await put(crypto.randomUUID(), { paused: true, stepsPerSecond: 1 }), 404);
  }));

Deno.test("submit with live: true writes the default speed before the job is there, only for an engine that shows", () =>
  withApi(async (world, api) => {
    const submit = async (action: string, liveFlag: boolean) => {
      const seeded = await world.seedProbeRecipe({ action });
      const response = await api.request(`/api/v1/projects/${seeded.projectId}/jobs`, {
        method: "POST",
        key: crypto.randomUUID(),
        json: { recipeId: seeded.recipeId, live: liveFlag },
      });
      assert.equal(response.status, 202);
      return (await response.json()).attempt.id as string;
    };
    const control = (id: string) =>
      Deno.readTextFile(liveControlPath(world.dataDir, id)).then(parseControl, () => null);
    assert.equal(await control(await submit("md", true)), null); // the engines do not list `live`
    await world.writeEngines(world.engines.map((e) => ({ ...e, features: [...e.features, "live"] })));
    assert.deepEqual(await control(await submit("md", true)), { paused: false, stepsPerSecond: 600 });
    assert.deepEqual(await control(await submit("mc", true)), { paused: false, stepsPerSecond: 30 });
    assert.equal(await control(await submit("md", false)), null);
    assert.equal(await control(await submit("analyze", true)), null);
    assert.ok((await Deno.stat(liveDir(world.dataDir))).isDirectory);
  }));
