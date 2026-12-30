/// <reference path="../../../../tests/web/commands.d.ts" />
import { afterEach, expect, it } from "vitest";
import { commands } from "vitest/browser";
import { createApi } from "../api/endpoints.ts";
import { createClientLog } from "../clientLog.ts";
import { metrics, phase, snapshot, terminal } from "../testdata/snapshot.ts";
import { watchAttempt } from "./eventStream.ts";
import type { StreamView } from "./streamStep.ts";

const ids: number[] = [];
afterEach(async () => {
  for (const id of ids.splice(0)) await commands.stopServer(id);
});

function client(baseUrl: string) {
  const log = createClientLog({ level: "debug", now: () => 0 });
  const api = createApi({ baseUrl, fetchImpl: fetch, log, onServerVersion: () => {}, sleep: async () => {} });
  return { api, log };
}

/** Timers that fire only when the test asks. */
function manualTimers() {
  const pending = new Map<number, { fn: () => void; ms: number }>();
  let next = 0;
  return {
    pending,
    set(fn: () => void, ms: number) {
      next += 1;
      pending.set(next, { fn, ms });
      return next;
    },
    clear(id: number) {
      pending.delete(id);
    },
    fire(ms: number) {
      for (const [id, timer] of [...pending]) {
        if (timer.ms !== ms) continue;
        pending.delete(id);
        timer.fn();
      }
    },
  };
}

async function run(replies: Parameters<typeof commands.startServer>[0][string]) {
  const server = await commands.startServer({ "GET /api/v1/attempts/a1/events": replies });
  ids.push(server.id);
  const { api, log } = client(server.url);
  const views: StreamView[] = [];
  const watch = watchAttempt({
    initial: snapshot(0, { state: "queued" }), api, open: (url) => new EventSource(url), timers: manualTimers(),
    now: () => 1, onState: (v) => views.push(v),
  });
  await expect.poll(() => views.at(-1)?.snapshot.state).toBe("succeeded");
  await expect.poll(() => commands.serverStreams(server.id)).toBe(0);
  watch.close();
  return log;
}

const keysOf = (log: ReturnType<typeof createClientLog>, event: string) =>
  Object.keys(log.entries().find((e) => e.event === event) ?? {}).sort();

it("follows a run to its end and logs the stream state", async () => {
  const log = await run([{ status: 200, sse: [phase(1), metrics(2), terminal(3)] }]);
  expect(keysOf(log, "client_stream_state")).toEqual(["attemptId", "event", "level", "status", "ts"]);
});

it("resyncs across a gap", async () => {
  const log = await run([
    { status: 200, sse: [phase(1), terminal(3)] },
    { status: 200, sse: [metrics(2), terminal(3)] },
  ]);
  expect(keysOf(log, "client_resync")).toEqual(["attemptId", "code", "event", "level", "ts"]);
});

it("turns polling, then stale, when nothing answers", { timeout: 30000 }, async () => {
  const { api } = client("http://127.0.0.1:1");
  const timers = manualTimers();
  const statuses: string[] = [];
  const watch = watchAttempt({
    initial: snapshot(0), api, open: (url) => new EventSource(url), timers, now: () => 1,
    onState: (v) => statuses.push(v.connectivity.status),
  });
  await expect.poll(() => {
    timers.fire(3000);
    return statuses.at(-1);
  }, { timeout: 20000, interval: 200 }).toBe("polling");
  timers.fire(2000);
  await expect.poll(() => statuses.at(-1)).toBe("stale");
  watch.close();
  expect(timers.pending.size).toBe(0);
});

it("counts a line that is not JSON as a stream error", async () => {
  const server = await commands.startServer({ "GET /api/v1/attempts/a1/events": [{ status: 200, sse: [phase(1)] }] });
  ids.push(server.id);
  const { api } = client(server.url);
  const sources: EventSource[] = [];
  const views: StreamView[] = [];
  const watch = watchAttempt({
    initial: snapshot(0), api, timers: manualTimers(), now: () => 1, onState: (v) => views.push(v),
    open: (url) => { const source = new EventSource(url); sources.push(source); return source; },
  });
  await expect.poll(() => views.at(-1)?.snapshot.seq).toBe(1);
  for (let i = 0; i < 3; i += 1) sources[0]!.dispatchEvent(new MessageEvent("phase", { data: "{" }));
  expect(views.at(-1)?.connectivity.status).toBe("polling");
  watch.close();
});

it("opens a new source after an error reply closed the last one, and aborts what is in flight on close", async () => {
  const server = await commands.startServer({
    "GET /api/v1/attempts/a1/events": [{ status: 500 }],
    "GET /api/v1/attempts/a1": [{ status: 200, hang: true }],
  });
  ids.push(server.id);
  const { api } = client(server.url);
  const timers = manualTimers();
  let opened = 0;
  const watch = watchAttempt({
    initial: snapshot(0), api, timers, now: () => 1, onState: () => {},
    open: (url) => { opened += 1; return new EventSource(url); },
  });
  await expect.poll(() => [...timers.pending.values()].some((t) => t.ms === 3000)).toBe(true);
  timers.fire(3000);
  expect(opened).toBe(2);
  // Silence makes it ask for a snapshot, which never answers.
  timers.fire(15000);
  await expect.poll(async () => (await commands.serverRequests(server.id)).some((r) => r.path === "/api/v1/attempts/a1")).toBe(true);
  // The request's own time limit passes: a failed snapshot, after which it listens for silence again.
  timers.fire(5000);
  await expect.poll(() => [...timers.pending.values()].some((t) => t.ms === 15000)).toBe(true);
  timers.fire(15000);
  await expect.poll(async () => (await commands.serverRequests(server.id)).filter((r) => r.path === "/api/v1/attempts/a1").length).toBe(2);
  watch.close();
  expect(timers.pending.size).toBe(0);
});

it("follows the browser going offline and online, and takes a snapshot that is ahead", async () => {
  const server = await commands.startServer({
    "GET /api/v1/attempts/a1/events": [{ status: 200, sse: [phase(1)] }],
    "GET /api/v1/attempts/a1": [{ status: 200, json: snapshot(5) }],
  });
  ids.push(server.id);
  const { api } = client(server.url);
  const timers = manualTimers();
  const sources: EventSource[] = [];
  const views: StreamView[] = [];
  const watch = watchAttempt({
    initial: snapshot(0), api, timers, now: () => 1, onState: (v) => views.push(v),
    open: (url) => { const source = new EventSource(url); sources.push(source); return source; },
  });
  await expect.poll(() => views.at(-1)?.snapshot.seq).toBe(1);
  window.dispatchEvent(new Event("offline"));
  expect(views.at(-1)?.connectivity.status).toBe("offline");
  window.dispatchEvent(new Event("online"));
  await expect.poll(() => sources.length).toBe(2);
  // What the source that was closed still delivers is dropped.
  const seen = views.length;
  sources[0]!.dispatchEvent(new MessageEvent("phase", { data: JSON.stringify(phase(9)) }));
  sources[0]!.dispatchEvent(new Event("error"));
  expect(views.length).toBe(seen);
  timers.fire(15000);
  await expect.poll(() => views.at(-1)?.snapshot.seq).toBe(5);
  watch.close();
});
