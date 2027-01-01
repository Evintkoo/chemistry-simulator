import assert from "node:assert/strict";
import {
  controlText,
  liveControlPath,
  liveDir,
  liveFramePath,
  liveStatePath,
  liveWatchedPath,
  parseControl,
  writeLiveControl,
} from "@bstudio/server-kit";
import { startApi } from "../../../../tests/backend/helpers/api.ts";
import { makeWorld, type World } from "../../../../tests/backend/helpers/world.ts";
import { jobs } from "./jobs.ts";
import { createApp } from "../app.ts";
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
  const END = new TextEncoder().encode("END");
  return {
    async next(): Promise<Uint8Array | null> {
      for (;;) {
        if (buffer.length >= 4) {
          const length = new DataView(buffer.buffer, buffer.byteOffset).getUint32(0, true);
          if (length === 0xffffffff) {
            buffer = buffer.slice(4);
            return END;
          }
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

const text = (bytes: Uint8Array | null) => bytes === null ? null : new TextDecoder().decode(bytes);

/** The next message that is not a heartbeat. */
async function nextOf(stream: ReturnType<typeof messages>) {
  for (;;) {
    const bytes = await stream.next();
    if (bytes === null || bytes.length > 0) return bytes;
  }
}

Deno.test("the stream says what holds, sends each new frame once, beats, and ends with an end message", () =>
  withApi(async (world, api) => {
    const { id } = await attempt(world, "queued");
    await writeLiveControl(world.dataDir, id, { paused: false, stepsPerSecond: 600 });
    const stream = messages(await api.request(`/api/v1/attempts/${id}/live`));
    assert.equal(text(await nextOf(stream)), '{"live":true,"paused":false,"stepsPerSecond":600}');
    assert.deepEqual(await stream.next(), new Uint8Array(0)); // queued: heartbeats only
    assert.ok(Date.now() - (await Deno.stat(liveWatchedPath(world.dataDir, id))).mtime!.getTime() < 5000);
    await Deno.writeFile(liveFramePath(world.dataDir, id), frame(1));
    assert.deepEqual(await nextOf(stream), frame(1));
    assert.deepEqual(await stream.next(), new Uint8Array(0)); // the same frame is not sent again
    // A rule overruled the wish: the viewers hear it.
    await Deno.writeTextFile(liveStatePath(world.dataDir, id), controlText({ paused: false, stepsPerSecond: 0 }));
    assert.equal(text(await nextOf(stream)), '{"live":true,"paused":false,"stepsPerSecond":0}');
    await Deno.writeFile(liveFramePath(world.dataDir, id), frame(2));
    await world.sql`update app.attempts set state = 'cancelled' where id = ${id}`;
    const rest = [];
    for (let bytes = await nextOf(stream); bytes !== null; bytes = await nextOf(stream)) rest.push(bytes);
    assert.deepEqual(rest.at(-1), new TextEncoder().encode("END"));
    assert.ok(rest.some((m) => m.length === frame(2).length), "the last frame comes before the end");
  }));

Deno.test("a failed state read keeps the stream; shutdown breaks it instead of ending it", async () => {
  const world = await makeWorld(import.meta.url);
  const shutdown = new AbortController();
  const api = startApi(world, [live], { liveHeartbeatMs: 100, shutdown: shutdown.signal });
  try {
    const { id } = await attempt(world, "running");
    const stream = messages(await api.request(`/api/v1/attempts/${id}/live`));
    await nextOf(stream); // the control state
    await world.sql`alter table app.attempts rename to attempts_away`;
    await new Promise((done) => setTimeout(done, 1200)); // two state reads fail
    await world.sql`alter table app.attempts_away rename to attempts`;
    await Deno.writeFile(liveFramePath(world.dataDir, id), frame(1));
    assert.deepEqual(await nextOf(stream), frame(1));
    shutdown.abort();
    await assert.rejects(async () => {
      for (;;) if (await stream.next() === null) return;
    }, "the stream ended as if the run had");
  } finally {
    await api.stop();
    await world.close();
  }
});

Deno.test("GET live-control says what holds: the wish while queued, the state while running, nothing when final", () =>
  withApi(async (world, api) => {
    const get = async (id: string) => await (await api.request(`/api/v1/attempts/${id}/live-control`)).json();
    const none = { live: false, paused: false, stepsPerSecond: 0 };
    const queued = await attempt(world, "queued");
    assert.deepEqual(await get(queued.id), none);
    await writeLiveControl(world.dataDir, queued.id, { paused: true, stepsPerSecond: 30 });
    assert.deepEqual(await get(queued.id), { live: true, paused: true, stepsPerSecond: 30 });
    // Running without a live picture (a retry, a sweep): a control file alone does not make it live.
    const running = await attempt(world, "running");
    await writeLiveControl(world.dataDir, running.id, { paused: true, stepsPerSecond: 30 });
    assert.deepEqual(await get(running.id), none);
    await Deno.writeTextFile(liveStatePath(world.dataDir, running.id), controlText({ paused: false, stepsPerSecond: 0 }));
    assert.deepEqual(await get(running.id), { live: true, paused: false, stepsPerSecond: 0 });
    await world.sql`update app.attempts set state = 'cancelled' where id = ${running.id}`;
    assert.deepEqual(await get(running.id), none);
    assert.equal((await api.request(`/api/v1/attempts/${crypto.randomUUID()}/live-control`)).status, 404);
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
    assert.equal(await put(running.id, { paused: true, stepsPerSecond: 0.001 }), 400);
    assert.equal(await put(running.id, { paused: true, stepsPerSecond: 0.01 }), 204);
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

Deno.test("retry and resume take live like submit, and every snapshot says whether it was live", () =>
  withApi(async (world, api) => {
    await world.writeEngines(world.engines.map((e) => ({ ...e, features: [...e.features, "live"] })));
    const post = async (path: string, json?: unknown) => {
      const response = await api.request(`/api/v1${path}`, { method: "POST", key: crypto.randomUUID(), json });
      assert.equal(response.status, 202, path);
      return (await response.json()).attempt as { id: string; live: boolean };
    };
    const control = (id: string) => Deno.readTextFile(liveControlPath(world.dataDir, id)).then(parseControl, () => null);

    const seeded = await world.seedProbeRecipe({ action: "md" });
    const first = await post(`/projects/${seeded.projectId}/jobs`, { recipeId: seeded.recipeId, live: true });
    assert.equal(first.live, true);
    await world.sql`update app.attempts set state = 'interrupted', validity = 'invalid' where id = ${first.id}`;
    const again = await post(`/attempts/${first.id}/retry`, { live: true });
    assert.equal(again.live, true);
    assert.deepEqual(await control(again.id), { paused: false, stepsPerSecond: 600 });
    await world.sql`update app.attempts set state = 'interrupted', validity = 'invalid' where id = ${again.id}`;
    const plain = await post(`/attempts/${again.id}/retry`); // no body at all
    assert.equal(plain.live, false);
    assert.equal(await control(plain.id), null);
    const list = await (await api.request(`/api/v1/jobs?projectId=${seeded.projectId}`)).json();
    assert.equal(list.items[0].attempt.live, false);

    const stopped = await world.seedResult([{ name: "checkpoint.bin", bytes: new Uint8Array([1]) }], {
      state: "cancelled",
      action: "md",
    });
    const resumed = await post(`/attempts/${stopped.attemptId}/resume`, { live: true });
    assert.equal(resumed.live, true);
    assert.deepEqual(await control(resumed.id), { paused: false, stepsPerSecond: 600 });
    const bad = await api.request(`/api/v1/attempts/${resumed.id}/retry`, {
      method: "POST",
      key: crypto.randomUUID(),
      json: { live: "yes" },
    });
    assert.equal(bad.status, 400);
  }));

Deno.test("a queued attempt says what it waits for, the paused run first", () =>
  withApi(async (world, api) => {
    const get = async (id: string) => await (await api.request(`/api/v1/attempts/${id}`)).json();
    const queued = await attempt(world, "queued");
    assert.equal((await get(queued.id)).waitingFor, undefined); // nothing is ahead of it
    const older = await attempt(world, "running");
    const paused = await attempt(world, "running");
    await world.sql`update app.attempts set started_at = clock_timestamp() - interval '1 hour' where id = ${older.id}`;
    await world.sql`update app.attempts set started_at = clock_timestamp() where id = ${paused.id}`;
    const first = (await get(queued.id)).waitingFor;
    assert.deepEqual([first.attemptId, first.state, first.paused], [older.id, "running", false]);
    assert.equal(typeof first.projectName, "string");
    await Deno.mkdir(liveDir(world.dataDir), { recursive: true });
    await Deno.writeTextFile(liveStatePath(world.dataDir, paused.id), controlText({ paused: true, stepsPerSecond: 600 }));
    const second = (await get(queued.id)).waitingFor;
    assert.deepEqual([second.attemptId, second.paused], [paused.id, true]);
    const list = await (await api.request("/api/v1/jobs?state=queued")).json();
    assert.equal(list.items[0].attempt.waitingFor.attemptId, paused.id);
    assert.equal((await get(older.id)).waitingFor, undefined);
  }));

const deps = (world: World, shutdown?: AbortSignal) => ({
  sql: world.sql,
  config: world.config,
  log: world.log,
  liveHeartbeatMs: 50,
  shutdown,
});

/** Without a socket, so that a cancel or a server stop reaches the stream at once. */
const streamOf = async (app: ReturnType<typeof createApp>, world: World, id: string) => {
  const host = `localhost:${world.config.port}`;
  const response = await app.fetch(new Request(`http://${host}/api/v1/attempts/${id}/live`, { headers: { host } }));
  assert.equal(response.status, 200);
  return response.body!.getReader();
};

async function drain(reader: ReadableStreamDefaultReader<Uint8Array>): Promise<void> {
  while (!(await reader.read()).done);
}

Deno.test("a stream closes, is left or breaks the same way with and without a server stop to listen for", async () => {
  const world = await makeWorld(import.meta.url);
  try {
    await Deno.mkdir(liveDir(world.dataDir), { recursive: true });
    for (const shutdown of [undefined, new AbortController().signal]) {
      const app = createApp(deps(world, shutdown), [live]);
      const done = await attempt(world, "succeeded");
      await drain(await streamOf(app, world, done.id));

      const left = await attempt(world, "running");
      const reader = await streamOf(app, world, left.id);
      await reader.read();
      await reader.cancel();

      // A frame that cannot be read: the stream breaks, it does not end.
      const broken = await attempt(world, "running");
      await Deno.mkdir(liveFramePath(world.dataDir, broken.id));
      await assert.rejects(drain(await streamOf(app, world, broken.id)));

      // The project goes to the bin while it is watched.
      const binned = await attempt(world, "running");
      const watching = await streamOf(app, world, binned.id);
      await watching.read();
      await world.sql`update app.projects set deleted_at = clock_timestamp(), purge_at = clock_timestamp() where id = ${binned.projectId}`;
      await assert.rejects(drain(watching), /not found/);
    }
  } finally {
    await world.close();
  }
});

Deno.test("a server stop after the reader left is nothing new, and a watched file that cannot be written is let be", async () => {
  const world = await makeWorld(import.meta.url);
  try {
    // A file where the folder belongs.
    await Deno.writeTextFile(liveDir(world.dataDir), "");
    const stop = new AbortController();
    const app = createApp(deps(world, stop.signal), [live]);
    const { id } = await attempt(world, "running");
    const reader = await streamOf(app, world, id);
    assert.equal((await reader.read()).done, false);
    stop.abort();
    await assert.rejects(drain(reader), /stopping/);
    await reader.cancel().catch(() => {});
  } finally {
    await world.close();
  }
});
