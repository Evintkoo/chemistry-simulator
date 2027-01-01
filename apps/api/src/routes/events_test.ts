import assert from "node:assert/strict";
import { createApp } from "../app.ts";
import { appendEvent } from "@bstudio/server-kit";
import { startApi } from "../../../../tests/backend/helpers/api.ts";
import { assertEvent } from "../../../../tests/backend/helpers/logs.ts";
import { makeWorld, type World } from "../../../../tests/backend/helpers/world.ts";
import { events, planReplay } from "./events.ts";

type Frame = { id: number; event: string; data: Record<string, unknown> };

const parse = (text: string): Frame[] =>
  text.split("\n\n").filter((block) => block.startsWith("id: ")).map((block) => {
    const [id, event, data] = block.split("\n");
    return { id: Number(id.slice(4)), event: event.slice(7), data: JSON.parse(data.slice(6)) };
  });

async function attempt(world: World, events: number, state = "running") {
  const { recipeId, projectId } = await world.seedProbeRecipe();
  const key = crypto.randomUUID();
  const [{ id: jobId }] = await world.sql<{ id: string }[]>`
    insert into app.jobs (project_id, recipe_id, idempotency_key, request_sha256) values (${projectId}, ${recipeId}, ${key}, ${key}) returning id`;
  const [{ id }] = await world.sql<{ id: string }[]>`
    insert into app.attempts (job_id, attempt_no, state, seq) values (${jobId}, 1, ${state}, ${events}) returning id`;
  await world.sql`insert into app.events (attempt_id, seq, kind, body)
    select ${id}, n, 'metrics', jsonb_build_object('type', 'metrics', 'step', n, 'total', ${events}::int, 'values', '{}'::jsonb)
      from generate_series(1, ${events}::int) n`;
  return { id, projectId };
}

// State and terminal event in one transaction, as the scheduler commits them.
const finish = (world: World, id: string) =>
  world.sql.begin(async (tx) => {
    await appendEvent(tx, id, ["running"], "terminal", { type: "terminal", state: "succeeded", validity: "accepted", code: null });
    await tx`update app.attempts set state = 'succeeded' where id = ${id}`;
  });

Deno.test("planReplay", () => {
  assert.equal(planReplay(0, 0), "replay");
  assert.equal(planReplay(5, 5), "replay");
  assert.equal(planReplay(6, 5), "resync");
});

Deno.test("events replay without loss, resync and close", async () => {
  const world = await makeWorld(import.meta.url);
  const api = startApi(world, [events], { ssePollMs: 20, sseHeartbeatMs: 50 });
  const open = async (id: string, query = "", headers: Record<string, string> = {}) => {
    const response = await api.request(`/api/v1/attempts/${id}/events${query}`, { headers });
    assert.equal(response.status, 200);
    assert.equal(response.headers.get("content-type"), "text/event-stream");
    assert.equal(response.headers.get("cache-control"), "no-store");
    return response;
  };
  try {
    const { id } = await attempt(world, 1200);
    const response = await open(id);
    const all = response.text();
    await finish(world, id);
    const frames = parse(await all);
    assert.equal(frames.length, 1201);
    assert.deepEqual(frames.map((f) => f.id), Array.from({ length: 1201 }, (_, i) => i + 1));
    assert.equal(frames[0].data.attemptId, id);
    assert.equal(frames[0].data.type, "metrics");
    assert.equal(frames[1200].event, "terminal");
    assertEvent(world.lines, "sse_open", { replayed: 1200 });
    assertEvent(world.lines, "sse_close", { reason: "terminal" });

    // Last-Event-ID wins over ?after; a cursor past a finished attempt repeats the terminal frame.
    assert.equal(parse(await (await open(id, "?after=1", { "Last-Event-ID": "1199" })).text())[0].id, 1200);
    const again = parse(await (await open(id, "?after=1206")).text());
    assert.deepEqual(again.map((f) => [f.id, f.event]), [[1201, "terminal"]]);

    const live = await attempt(world, 3);
    const resync = parse(await (await open(live.id, "?after=8")).text());
    assert.deepEqual(resync.map((f) => f.event), ["resync"]);
    assert.equal(resync[0].data.type, "resync");

    // Reconnect while events are appended: no gap, no repeat.
    const reader = (await open(live.id)).body!.pipeThrough(new TextDecoderStream()).getReader();
    let text = "";
    while (parse(text).length < 3) text += (await reader.read()).value;
    while (!text.includes(": hb")) text += (await reader.read()).value;
    await reader.cancel();
    const rest = open(live.id, "", { "Last-Event-ID": "3" });
    for (let n = 0; n < 5; n++) {
      await world.sql.begin((tx) => appendEvent(tx, live.id, ["running"], "warning", { type: "warning", code: "w" }));
    }
    await finish(world, live.id);
    assert.deepEqual(parse(await (await rest).text()).map((f) => f.id), [4, 5, 6, 7, 8, 9]);

    const hidden = await attempt(world, 1);
    const stream = (await open(hidden.id)).text();
    await world.sql`update app.projects set deleted_at = clock_timestamp(), purge_at = clock_timestamp() where id = ${hidden.projectId}`;
    assert.equal(parse(await stream).length, 1);
    assertEvent(world.lines, "sse_close", { reason: "hidden" });
  } finally {
    await api.stop();
    await world.close();
  }
});

Deno.test("cursors, unknown attempts, a lost table, a client that leaves and a shutdown", async () => {
  const world = await makeWorld(import.meta.url);
  const shutdown = new AbortController();
  const app = createApp(
    { sql: world.sql, config: world.config, log: world.log, ssePollMs: 20, shutdown: shutdown.signal },
    [events],
  );
  const open = (id: string, query = "") =>
    app.request(`/api/v1/attempts/${id}/events${query}`, { headers: { host: `localhost:${world.config.port}` } });
  const closed = (reason: string) => assertEvent(world.lines, "sse_close", { reason });
  try {
    const live = await attempt(world, 1);
    assert.equal((await open(live.id, "?after=x")).status, 400);
    assert.equal((await open(crypto.randomUUID())).status, 404);

    // The client goes away while the stream waits for the next event.
    const leaving = (await open(live.id)).body!.getReader();
    await leaving.read();
    const waiting = leaving.read();
    await new Promise((r) => setTimeout(r, 50));
    await leaving.cancel();
    await waiting;
    closed("client");

    const stopping = (await open(live.id)).text();
    await new Promise((r) => setTimeout(r, 50));
    shutdown.abort();
    assert.equal(parse(await stopping).length, 1);

    // The table goes away under an open stream: the stream fails, it does not hang.
    const other = createApp({ sql: world.sql, config: world.config, log: world.log, ssePollMs: 20 }, [events]);
    const broken = (await other.request(`/api/v1/attempts/${live.id}/events`, {
      headers: { host: `localhost:${world.config.port}` },
    })).body!.getReader();
    await broken.read();
    await world.sql`alter table app.events rename to events_gone`;
    await assert.rejects(async () => {
      while (!(await broken.read()).done);
    });
    closed("error");
  } finally {
    await world.close();
  }
});

Deno.test("the live mark of the queued event is not part of the stream", async () => {
  const world = await makeWorld(import.meta.url);
  const api = startApi(world, [events], { ssePollMs: 20 });
  try {
    const { id } = await attempt(world, 0, "queued");
    await world.sql`insert into app.events (attempt_id, seq, kind, body)
      values (${id}, 1, 'phase', '{"type":"phase","phase":"queued","state":"queued","live":true}')`;
    await world.sql`update app.attempts set seq = 2, state = 'cancelled' where id = ${id}`;
    await world.sql`insert into app.events (attempt_id, seq, kind, body)
      values (${id}, 2, 'terminal', '{"type":"terminal","state":"cancelled","validity":null,"code":null}')`;
    const [queued] = parse(await (await api.request(`/api/v1/attempts/${id}/events`)).text());
    assert.deepEqual(Object.keys(queued.data).sort(), ["at", "attemptId", "phase", "seq", "state", "type"]);
  } finally {
    await api.stop();
    await world.close();
  }
});

Deno.test("a reader that leaves before the stream has waited once is let go", async () => {
  const world = await makeWorld(import.meta.url);
  const app = createApp({ sql: world.sql, config: world.config, log: world.log, ssePollMs: 20 }, [events]);
  try {
    const { id } = await attempt(world, 0, "queued");
    const host = `localhost:${world.config.port}`;
    const response = await app.fetch(new Request(`http://${host}/api/v1/attempts/${id}/events`, { headers: { host } }));
    await response.body!.cancel();
    assertEvent(world.lines, "sse_close", { reason: "client" });
  } finally {
    await world.close();
  }
});
