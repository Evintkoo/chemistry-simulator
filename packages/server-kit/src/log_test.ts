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

Deno.test("without a writer a line goes to the console with a trace id of its own", () => {
  const lines: string[] = [];
  const original = console.log;
  console.log = (line: string) => lines.push(line);
  try {
    makeLog({ service: "engine", version: "v", level: "debug" })({ event: "step", step: "claim" });
  } finally {
    console.log = original;
  }
  const got = JSON.parse(lines[0]);
  assert.equal(got.level, "debug");
  assert.match(got.trace_id, /^[0-9a-f-]{36}$/);
});
