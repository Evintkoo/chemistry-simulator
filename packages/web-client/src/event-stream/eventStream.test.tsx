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
