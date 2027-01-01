// deno-lint-ignore-file require-await -- callbacks must return a promise
import assert from "node:assert/strict";
import {
  checkLine,
  eventCap,
  lineState,
  outcomeOf,
  runWorker,
  throttle,
  throttleStart,
  type Throttle,
  type WorkerEvent,
  type WorkerRun,
  type WorkerSpec,
} from "./run-worker.ts";
import { storeEvent } from "./supervisor.ts";
import { makeWorld } from "../../../tests/backend/helpers/world.ts";
import { reapSlot } from "./limits.ts";

const base = { protocol: "1.0", job_id: "j", attempt_id: "a" };
const phase = (seq: number, name = "compute") => ({ ...base, type: "event", seq, kind: "phase", phase: name, progress: null });
const metrics = (seq: number, values: Record<string, number> = { e: -1 }) => ({
  ...base,
  type: "event",
  seq,
  kind: "metrics",
  step: seq,
  total: null,
  values,
});
const warning = (seq: number, code = "w", message = "m") => ({ ...base, type: "event", seq, kind: "warning", code, message });
const terminal = (seq: number) => ({
  ...base,
  type: "terminal",
  seq,
  outcome: "succeeded",
  error: null,
  manifest_ref: null,
  manifest_sha256: null,
});

const bytes = (value: unknown) => new TextEncoder().encode(typeof value === "string" ? value : JSON.stringify(value));

/** The verdict on the last of these lines. */
function verdict(...lines: unknown[]): string {
  const state = lineState("j", "a");
  let last = "ok";
  for (const line of lines) {
    const checked = checkLine(bytes(line), state);
    last = checked.ok ? "ok" : checked.code;
  }
  return last;
}

const padded = (length: number) => {
  const text = JSON.stringify(phase(1));
  return text + " ".repeat(length - text.length);
};

Deno.test("checkLine accepts each value at its limit and refuses one past it", () => {
  assert.equal(verdict(padded(262144)), "ok");
  assert.equal(verdict(padded(262145)), "line_too_long");
  const keys = (n: number) => Object.fromEntries(Array.from({ length: n }, (_, i) => [`k${i}`, 1]));
  assert.equal(verdict(metrics(1, keys(32))), "ok");
  assert.equal(verdict(metrics(1, keys(33))), "too_many_keys");
  for (const [at, over] of [[64, false], [65, true]] as const) {
    const expected = over ? "too_long" : "ok";
    assert.equal(verdict(metrics(1, { ["k".repeat(at)]: 1 })), expected);
    assert.equal(verdict(phase(1, "p".repeat(at))), expected);
    assert.equal(verdict(warning(1, "c".repeat(at))), expected);
  }
  assert.equal(verdict(warning(1, "c", "m".repeat(1024))), "ok");
  assert.equal(verdict(warning(1, "c", "m".repeat(1025))), "too_long");
  const warnings = (n: number) => Array.from({ length: n }, (_, i) => warning(i + 1));
  assert.equal(verdict(...warnings(100)), "ok");
  assert.equal(verdict(...warnings(101)), "too_many_warnings");
});

Deno.test("checkLine refuses wrong ids, gaps, lines after terminal and anything that is not an event", () => {
  assert.equal(verdict(phase(1), terminal(2)), "ok");
  assert.equal(verdict({ ...phase(1), job_id: "other" }), "wrong_id");
  assert.equal(verdict({ ...phase(1), attempt_id: "other" }), "wrong_id");
  assert.equal(verdict(phase(1), phase(3)), "seq");
  assert.equal(verdict(terminal(1), phase(2)), "after_terminal");
  assert.equal(verdict("x"), "bad_json");
  assert.equal(verdict({ ...phase(1), extra: 1 }), "schema");
  assert.equal(verdict(JSON.stringify(metrics(1)).replace("-1", "1e400")), "schema"); // Infinity
  assert.equal(
    verdict({ protocol: "1.0", type: "request", request_id: "r", action: "capabilities" }),
    "schema",
  );
});

Deno.test("throttle emits at most one per window and keeps the latest", () => {
  let state: Throttle<string> = throttleStart;
  const step = (next: string | null, now: number) => {
    const [after, due] = throttle(state, next, now);
    state = after;
    return due;
  };
  assert.equal(step("a", 1000), "a");
  assert.equal(step("b", 1050), null);
  assert.equal(step("c", 1100), null);
  assert.equal(step(null, 1199), null);
  assert.equal(step(null, 1200), "c");
  assert.equal(step(null, 2000), null);
  assert.equal(step("d", 2000), "d");
});

Deno.test("the event cap is 5 per second of wall limit plus 200", () => {
  assert.equal(eventCap(3_600_000), 18_200);
  assert.equal(eventCap(10_000), 250);
  assert.equal(eventCap(1), 201);
});

async function run(
  argv: string[],
  onEvent: (e: WorkerEvent) => Promise<void> = async () => {},
  timeoutMs = 10_000,
  held?: () => boolean,
  maxMs?: number,
) {
  const inDir = await Deno.makeTempDir();
  const spec: WorkerSpec = {
    argv,
    options: { stdin: "piped", stdout: "piped", stderr: "piped" },
    request: { type: "request" },
    jobId: "j",
    attemptId: "a",
    timeoutMs,
    held,
    maxMs,
    inDir,
  };
  try {
    const result = await runWorker(spec, onEvent);
    assert.ok(result.ok);
    return result.value;
  } finally {
    await Deno.remove(inDir, { recursive: true });
  }
}

async function cat(lines: unknown[], onEvent?: (e: WorkerEvent) => Promise<void>): Promise<WorkerRun> {
  const file = await Deno.makeTempFile();
  await Deno.writeTextFile(file, lines.map((l) => (typeof l === "string" ? l : JSON.stringify(l)) + "\n").join(""));
  try {
    return await run(["/bin/cat", file], onEvent);
  } finally {
    await Deno.remove(file);
  }
}

Deno.test("events arrive in order and the terminal line is returned", async () => {
  const seen: number[] = [];
  const result = await cat([phase(1), metrics(2), warning(3), terminal(4)], async (e) => {
    seen.push(e.seq);
  });
  assert.deepEqual(seen.sort(), [1, 2, 3]);
  assert.equal(result.terminal?.seq, 4);
  assert.equal(result.violation, null);
  assert.equal(result.exitCode, 0);
  assert.equal(result.slotDirty, false);
});

Deno.test("a line that is not protocol is a violation", async () => {
  const result = await run(["/bin/echo", "x"]);
  assert.equal(result.violation?.code, "bad_json");
  assert.equal(result.violation?.line, 1);
  assert.equal(outcomeOf(result, { oomCounterRose: false, overOutput: false, cancelRequested: false }).code, "protocol_violation");
});

Deno.test("phases are stored up to the event cap and one more is a violation", async () => {
  const phases = (n: number) => Array.from({ length: n }, (_, i) => phase(i + 1));
  let stored = 0;
  const atCap = await cat(phases(250), async () => void stored++);
  assert.equal(atCap.violation, null);
  assert.equal(stored, 250);
  stored = 0;
  const past = await cat(phases(251), async () => void stored++);
  assert.equal(past.violation?.code, "too_many_events");
  assert.equal(stored, 250);
});

Deno.test("metrics paced for 2 s are stored 9 to 11 times, the last one included, and every warning", async () => {
  const script = `const start = performance.now();
    for (let i = 0; i < 100; i++) {
      await new Promise((r) => setTimeout(r, Math.max(0, start + i * 20 - performance.now())));
      const m = ${JSON.stringify(metrics(0))};
      console.log(JSON.stringify({ ...m, seq: i + (i > 50 ? 2 : 1), step: i }));
      if (i === 50) console.log(JSON.stringify({ ...${JSON.stringify(warning(0))}, seq: 52 }));
    }`;
  const steps: number[] = [];
  let warnings = 0;
  const result = await run([Deno.execPath(), "eval", script], async (e) => {
    if (e.kind === "metrics") steps.push(e.step);
    else warnings++;
  });
  assert.equal(result.violation, null);
  assert.ok(steps.length >= 9 && steps.length <= 11, `${steps.length} rows`);
  assert.equal(steps.at(-1), 99);
  assert.equal(warnings, 1);
});

Deno.test("the wall limit does not count while a run is held", async () => {
  const sleep = ["/bin/sleep", "1"];
  const free = await run(sleep, async () => {}, 300);
  assert.equal(free.timedOut, true);
  const held = await run(sleep, async () => {}, 300, () => true);
  assert.equal(held.timedOut, false);
  assert.equal(held.exitCode, 0);
  // Held for the first 600 ms only: the limit starts to count then.
  const began = performance.now();
  const late = await run(["/bin/sleep", "5"], async () => {}, 300, () => performance.now() - began < 600);
  assert.equal(late.timedOut, true);
  assert.ok(performance.now() - began >= 850, "stopped before the held time and the limit had passed");
});

Deno.test("a live run ends at its absolute limit however long it is held", async () => {
  const began = performance.now();
  const result = await run(["/bin/sleep", "5"], async () => {}, 100, () => true, 500);
  assert.equal(result.timedOut, true);
  assert.ok(performance.now() - began >= 500 && performance.now() - began < 3000);
});

Deno.test("what the database refuses is a violation: a NUL in a string, a body over 8192 bytes", async () => {
  const world = await makeWorld(import.meta.url);
  try {
    const { attemptId } = await world.seedResult([], { state: "running" });
    const store = (e: WorkerEvent) => storeEvent(world.sql, attemptId, e);
    const ok = await cat([metrics(1)], store);
    assert.equal(ok.violation, null);
    const nul = await cat([phase(1, "a\u0000b")], store);
    assert.equal(nul.violation?.code, "db_rejected");
    // No line within the limits reaches 8192 bytes of jsonb, so the body is grown on its way to the real table.
    const big = Object.fromEntries(Array.from({ length: 200 }, (_, i) => [`${i}`.padEnd(64, "k"), 1]));
    const over = await cat([metrics(1)], (e) => store({ ...e, values: big } as WorkerEvent));
    assert.equal(over.violation?.code, "db_rejected");
  } finally {
    await world.close();
  }
});

const quiet: WorkerRun = {
  spawnError: false,
  exitCode: 0,
  signal: null,
  timedOut: false,
  killed: false,
  terminal: null,
  violation: null,
  stderrFingerprint: null,
  slotDirty: false,
};

Deno.test("outcomeOf takes the first rule that matches", () => {
  const none = { oomCounterRose: false, overOutput: false, cancelRequested: false };
  const done = (outcome: "succeeded" | "nonconverged" | "failed" | "cancelled", code?: string) => ({
    ...terminal(1),
    protocol: "1.0" as const,
    type: "terminal" as const,
    outcome,
    error: code === undefined ? null : { code, message: "" },
  });
  const killed = { ...quiet, exitCode: null, signal: "SIGKILL" };
  const violation = { code: "seq", fingerprint: "0".repeat(12), line: 1 };
  const table: [WorkerRun, Partial<typeof none>, string, string | null][] = [
    [{ ...quiet, timedOut: true, violation }, { overOutput: true }, "interrupted", "wall_timeout"],
    [{ ...quiet, exitCode: null, signal: "SIGXCPU" }, {}, "interrupted", "wall_timeout"],
    [{ ...quiet, violation }, { overOutput: true }, "failed", "disk_exceeded"],
    [{ ...quiet, exitCode: null, signal: "SIGXFSZ" }, {}, "failed", "disk_exceeded"],
    [killed, { oomCounterRose: true }, "failed", "oom_killed"],
    [{ ...killed, killed: true }, { oomCounterRose: true }, "interrupted", "worker_killed"],
    [{ ...quiet, violation, exitCode: 101 }, {}, "failed", "protocol_violation"],
    [{ ...quiet, exitCode: 101 }, {}, "failed", "worker_trap"],
    [{ ...quiet, spawnError: true, exitCode: null }, {}, "failed", "start_failed"],
    [killed, {}, "interrupted", "worker_killed"],
    [quiet, {}, "failed", "protocol_violation"],
    [{ ...quiet, terminal: done("cancelled") }, {}, "failed", "protocol_violation"],
    [{ ...quiet, terminal: done("succeeded") }, {}, "succeeded", null],
    [{ ...quiet, terminal: done("nonconverged") }, {}, "nonconverged", null],
    [{ ...quiet, terminal: done("failed", "non_finite") }, {}, "failed", "non_finite"],
    [{ ...quiet, terminal: done("succeeded") }, { cancelRequested: true }, "cancelled", null],
    [{ ...quiet, timedOut: true }, { cancelRequested: true }, "cancelled", null],
  ];
  for (const [runOf, facts, state, code] of table) {
    assert.deepEqual(outcomeOf(runOf, { ...none, ...facts }), { state, code });
  }
});

/** `runWorker` on a real command with some of the spec replaced. */
async function withSpec(
  argv: string[],
  over: Partial<WorkerSpec>,
  onEvent: (e: WorkerEvent) => Promise<void> = async () => {},
  cancel?: AbortSignal,
) {
  const inDir = await Deno.makeTempDir();
  try {
    return await runWorker(
      {
        argv,
        options: { stdin: "piped", stdout: "piped", stderr: "piped" },
        request: { type: "request" },
        jobId: "j",
        attemptId: "a",
        timeoutMs: 10_000,
        inDir,
        ...over,
      },
      onEvent,
      cancel,
    );
  } finally {
    await Deno.remove(inDir, { recursive: true });
  }
}

const noFacts = { oomCounterRose: false, overOutput: false, cancelRequested: false };
const script = (code: string) => [Deno.execPath(), "eval", code];

Deno.test("a program that cannot be started is start_failed", async () => {
  const result = await withSpec(["/nonexistent/worker"], {});
  assert.ok(result.ok && result.value.spawnError);
  assert.deepEqual(outcomeOf(result.value, noFacts), { state: "failed", code: "start_failed" });
});

Deno.test("a cancel or a kill that was asked before the start still stops the worker", async () => {
  const aborted = AbortSignal.abort();
  const cancelled = await withSpec(["/bin/sleep", "30"], { graceMs: 100 }, undefined, aborted);
  assert.ok(cancelled.ok && cancelled.value.killed);
  const killed = await withSpec(["/bin/sleep", "30"], { kill: aborted });
  assert.ok(killed.ok && killed.value.killed);
  assert.equal(killed.value.signal, "SIGKILL");
});

Deno.test("linux: a reap that cannot empty its slot marks the slot dirty", async () => {
  // With no time at all the slot cannot be proven empty.
  const result = await withSpec(["/bin/true"], { reap: () => reapSlot(1, 0) });
  assert.ok(result.ok && result.value.slotDirty);
});

Deno.test("an event that cannot be stored for a reason of ours ends the run with an error, not an outcome", async () => {
  const world = await makeWorld(import.meta.url);
  try {
    const { attemptId } = await world.seedResult([], { state: "running" });
    await world.sql.end();
    const result = await withSpec(
      script(`console.log(${JSON.stringify(JSON.stringify(phase(1)))}); console.log(${JSON.stringify(JSON.stringify(phase(2)))});
        await new Promise((done) => setTimeout(done, 30_000));`),
      {},
      (e) => storeEvent(world.sql, attemptId, e),
    );
    assert.deepEqual(result, { ok: false, error: { code: "unavailable", message: "a worker event could not be stored" } });
  } finally {
    await world.close();
  }
});

Deno.test("what follows a refused line is read and thrown away", async () => {
  let stored = 0;
  // A grandchild still holds the pipe when the worker is killed, and writes a good line after the bad one.
  const late = `echo x; (sleep 0.3; echo '${JSON.stringify(phase(1))}') & wait`;
  const result = await withSpec(["/bin/sh", "-c", late], { drainMs: 30_000 }, async () => void stored++);
  assert.ok(result.ok);
  assert.equal(result.value.violation?.code, "bad_json");
  assert.equal(stored, 0);
});

Deno.test("a last line without its newline counts when the worker ended by itself", async () => {
  const result = await run(["/usr/bin/printf", "%s", JSON.stringify(terminal(1))]);
  assert.equal(result.terminal?.seq, 1);
  assert.equal(result.violation, null);
});

Deno.test("half a line is dropped when a signal ended the worker", async () => {
  const result = await run(script(`await Deno.stdout.write(new TextEncoder().encode('{"ha')); Deno.kill(Deno.pid, "SIGKILL");`));
  assert.equal(result.violation, null);
  assert.deepEqual(outcomeOf(result, noFacts), { state: "interrupted", code: "worker_killed" });
});

Deno.test("a line that grows past the limit without ever ending is refused while the worker still runs", async () => {
  const result = await run(script(`const bytes = new Uint8Array(300_000).fill(120);
    for (let done = 0; done < bytes.length;) done += await Deno.stdout.write(bytes.subarray(done));
    await new Promise((done) => setTimeout(done, 30_000));`));
  assert.equal(result.violation?.code, "line_too_long");
  assert.equal(result.violation?.line, 1);
  assert.equal(result.killed, true);
  assert.equal(result.timedOut, false);
});
