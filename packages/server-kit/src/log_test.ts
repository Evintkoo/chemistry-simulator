/// <reference lib="deno.ns" />
import assert from "node:assert/strict";
import { makeLog } from "./log.ts";

Deno.test("log writes the event's fields only and drops debug at info", () => {
  const lines: string[] = [];
  const log = makeLog({ service: "app", version: "v", level: "info", write: (line) => lines.push(line) });
  log({ event: "step", step: "claim" });
  assert.equal(lines.length, 0);
  log({ event: "request_refused", reason: "host", trace_id: "t", path: "/var/data/marker" } as never);
  const { ts, ...line } = JSON.parse(lines[0]);
  assert.ok(!Number.isNaN(Date.parse(ts)));
  assert.deepEqual(line, {
    level: "warn",
    event: "request_refused",
    service: "app",
    version: "v",
    trace_id: "t",
    reason: "host",
  });
  const debug = makeLog({ service: "engine", version: "v", level: "debug", write: (l) => lines.push(l) });
  debug({ event: "step", step: "claim" });
  assert.equal(JSON.parse(lines[1]).step, "claim");
});
