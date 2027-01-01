// One worker process: one request on stdin, NDJSON events on stdout. Its output is hostile input.
import { validateContract } from "@bstudio/contracts";
import { type DomainError, fingerprint, type Result } from "@bstudio/domain-core/base";

export const MAX_LINE_BYTES = 262144;
const STDERR_TAIL_BYTES = 4096;
const MAX_KEYS = 32;
const MAX_NAME = 64;
const MAX_MESSAGE = 1024;
const MAX_WARNINGS = 100;
export const METRICS_EVERY_MS = 200;
/** Stored events beyond one metrics event per throttle window: the 100 warnings and as many phases. */
const EXTRA_EVENTS = 200;

/** Cap on the stored events of one attempt, every kind counted: 5 per second of wall limit plus 200. */
export const eventCap = (wallLimitMs: number): number => Math.ceil(wallLimitMs / METRICS_EVERY_MS) + EXTRA_EVENTS;

type Ids = { readonly protocol: "1.0"; readonly job_id: string; readonly attempt_id: string; readonly seq: number };
export type WorkerEvent =
  & Ids
  & { readonly type: "event" }
  & (
    | { readonly kind: "phase"; readonly phase: string; readonly progress: number | null }
    | {
      readonly kind: "metrics";
      readonly step: number;
      readonly total: number | null;
      readonly values: Readonly<Record<string, number>>;
    }
    | { readonly kind: "warning"; readonly code: string; readonly message: string }
  );
export type TerminalLine = Ids & {
  readonly type: "terminal";
  readonly outcome: "succeeded" | "nonconverged" | "failed" | "cancelled";
  readonly error: { readonly code: string; readonly message: string } | null;
  readonly manifest_ref: string | null;
  readonly manifest_sha256: string | null;
};

export type Violation = { readonly code: string; readonly fingerprint: string; readonly line: number };

/** What `checkLine` remembers between lines. */
export type LineState = {
  readonly jobId: string;
  readonly attemptId: string;
  seq: number;
  lines: number;
  warnings: number;
  terminal: boolean;
};

export const lineState = (jobId: string, attemptId: string): LineState => ({
  jobId,
  attemptId,
  seq: 0,
  lines: 0,
  warnings: 0,
  terminal: false,
});

export type Checked =
  | { readonly ok: true; readonly line: WorkerEvent | TerminalLine }
  | { readonly ok: false; readonly code: string };

const bad = (code: string): Checked => ({ ok: false, code });

/** Checks one line (without its newline) against the protocol and the limits, and advances `state`. */
export function checkLine(bytes: Uint8Array, state: LineState): Checked {
  state.lines++;
  if (bytes.length > MAX_LINE_BYTES) return bad("line_too_long");
  let data: unknown;
  try {
    data = JSON.parse(new TextDecoder("utf-8", { fatal: true }).decode(bytes));
  } catch {
    return bad("bad_json");
  }
  if (!validateContract("protocol", data).ok) return bad("schema");
  const line = data as WorkerEvent | TerminalLine;
  if (line.type !== "event" && line.type !== "terminal") return bad("schema");
  if (state.terminal) return bad("after_terminal");
  if (line.job_id !== state.jobId || line.attempt_id !== state.attemptId) return bad("wrong_id");
  if (line.seq !== state.seq + 1) return bad("seq");
  state.seq = line.seq;
  if (line.type === "terminal") {
    state.terminal = true;
  } else if (line.kind === "phase") {
    if (line.phase.length > MAX_NAME) return bad("too_long");
  } else if (line.kind === "metrics") {
    const entries = Object.entries(line.values);
    if (entries.length > MAX_KEYS) return bad("too_many_keys");
    if (entries.some(([key]) => key.length > MAX_NAME)) return bad("too_long");
  } else {
    if (line.code.length > MAX_NAME || line.message.length > MAX_MESSAGE) return bad("too_long");
    if (++state.warnings > MAX_WARNINGS) return bad("too_many_warnings");
  }
  return { ok: true, line };
}

export type Throttle<T> = { readonly lastAt: number; readonly pending: T | null };
export const throttleStart: Throttle<never> = { lastAt: -Infinity, pending: null };

/** At most one item per `everyMs`, always the latest. `next: null` only asks whether the pending one is due. */
export function throttle<T>(
  state: Throttle<T>,
  next: T | null,
  now: number,
  everyMs = METRICS_EVERY_MS,
): [Throttle<T>, T | null] {
  const pending = next ?? state.pending;
  if (pending === null || now - state.lastAt < everyMs) return [{ lastAt: state.lastAt, pending }, null];
  return [{ lastAt: now, pending: null }, pending];
}

export type WorkerSpec = {
  readonly argv: readonly string[];
  readonly options: Deno.CommandOptions; // all three streams piped
  readonly request: Readonly<Record<string, unknown>>;
  readonly jobId: string;
  readonly attemptId: string;
  readonly timeoutMs: number;
  /** While this answers true (a live run paced or paused), time does not count toward `timeoutMs`. */
  readonly held?: () => boolean;
  /** Kills the run after this long, held or not. */
  readonly maxMs?: number;
  /** Where the `cancel` file is written on abort. */
  readonly inDir: string;
  /** Kills at once, without asking the worker first. */
  readonly kill?: AbortSignal;
  readonly onSpawn?: (pid: number) => void;
  /** Runs once the direct process is gone; kills what it left behind, and throws when it cannot. */
  readonly reap?: () => Promise<void>;
  readonly graceMs?: number;
  readonly drainMs?: number;
};

export type WorkerRun = {
  readonly spawnError: boolean;
  readonly exitCode: number | null; // null when a signal ended it
  readonly signal: string | null;
  readonly timedOut: boolean;
  /** This process sent SIGKILL. */
  readonly killed: boolean;
  readonly terminal: TerminalLine | null;
  readonly violation: Violation | null;
  readonly stderrFingerprint: string | null;
  /** `reap` failed: a process of the slot may still run, so neither its files nor the slot can be trusted. */
  readonly slotDirty: boolean;
};

/** Insert errors that only hostile event content can cause: an oversized body, a NUL in a string. */
const REJECTED_BY_DATABASE: readonly string[] = ["23514", "22P05"];

export async function runWorker(
  spec: WorkerSpec,
  onEvent: (event: WorkerEvent) => Promise<void>,
  cancel?: AbortSignal,
): Promise<Result<WorkerRun, DomainError>> {
  let child: Deno.ChildProcess;
  try {
    child = new Deno.Command(spec.argv[0], { ...spec.options, args: spec.argv.slice(1) }).spawn();
  } catch {
    return {
      ok: true,
      value: {
        spawnError: true,
        exitCode: null,
        signal: null,
        timedOut: false,
        killed: false,
        terminal: null,
        violation: null,
        stderrFingerprint: null,
        slotDirty: false,
      },
    };
  }
  spec.onSpawn?.(child.pid);

  let exited = false;
  let killed = false;
  let timedOut = false;
  let violation: Violation | null = null;
  let failure: unknown = null;
  let terminal: TerminalLine | null = null;
  const kill = () => {
    if (exited) return;
    killed = true;
    try {
      child.kill("SIGKILL");
    } catch {
      // already gone
    }
  };
  const violate = async (code: string, line: number) => {
    violation ??= { code, line, fingerprint: await fingerprint(`${code} at line ${line}`) };
    kill();
  };

  const began = performance.now();
  let spent = 0;
  let checked = began;
  let wasHeld = false;
  const timeout = setInterval(() => {
    const now = performance.now();
    // A round that began or ended held is not counted: pacing never brings the limit nearer.
    const holding = spec.held?.() === true;
    if (!holding && !wasHeld) spent += now - checked;
    wasHeld = holding;
    checked = now;
    if (spent >= spec.timeoutMs || now - began >= (spec.maxMs ?? Infinity)) {
      clearInterval(timeout);
      timedOut = true;
      kill();
    }
  }, Math.min(100, spec.timeoutMs));
  let grace: ReturnType<typeof setTimeout> | undefined;
  const onCancel = () => {
    // chmod after the write: the umask would otherwise hide the file from the worker.
    const file = `${spec.inDir}/cancel`;
    Deno.writeTextFile(file, "").then(() => Deno.chmod(file, 0o444)).catch(() => {});
    grace = setTimeout(kill, spec.graceMs ?? 3000);
  };
  if (cancel?.aborted) onCancel();
  else cancel?.addEventListener("abort", onCancel, { once: true });
  if (spec.kill?.aborted) kill();
  else spec.kill?.addEventListener("abort", kill, { once: true });

  let slotDirty = false;
  const gone = child.status.then(async (status) => {
    exited = true;
    try {
      await spec.reap?.();
    } catch {
      slotDirty = true;
    }
    return status;
  });
  gone.catch(() => {}); // awaited below

  try {
    const writer = child.stdin.getWriter();
    await writer.write(new TextEncoder().encode(JSON.stringify(spec.request) + "\n"));
    await writer.close();
  } catch {
    // the worker closed stdin or exited without reading; its exit says why
  }

  const lines = lineState(spec.jobId, spec.attemptId);
  let metrics: Throttle<WorkerEvent> = throttleStart;
  let flushTimer: ReturnType<typeof setTimeout> | undefined;
  // Events reach onEvent one at a time and in order, whether a line or the flush timer emits them.
  let queue: Promise<void> = Promise.resolve();
  let stored = 0;
  const deliver = (event: WorkerEvent): Promise<void> => {
    queue = queue.then(async () => {
      if (violation !== null || failure !== null) return;
      // A run held by its viewer goes on longer than its wall limit and may report for as long.
      const cap = eventCap(Math.max(spec.timeoutMs, performance.now() - began));
      if (++stored > cap) return await violate("too_many_events", lines.lines);
      try {
        await onEvent(event);
      } catch (e) {
        if (REJECTED_BY_DATABASE.includes(String((e as { code?: string }).code))) {
          await violate("db_rejected", lines.lines);
        } else {
          failure = e;
          kill();
        }
      }
    });
    return queue;
  };
  const offer = async (next: WorkerEvent | null) => {
    let due: WorkerEvent | null;
    [metrics, due] = throttle(metrics, next, performance.now());
    clearTimeout(flushTimer);
    if (metrics.pending !== null) {
      flushTimer = setTimeout(() => offer(null), metrics.lastAt + METRICS_EVERY_MS - performance.now());
    }
    if (due !== null) await deliver(due);
  };

  const onLine = async (bytes: Uint8Array) => {
    const checked = checkLine(bytes, lines);
    if (!checked.ok) return await violate(checked.code, lines.lines);
    const line = checked.line;
    if (line.type === "terminal") terminal = line;
    else if (line.kind === "metrics") await offer(line);
    else await deliver(line);
  };

  // After exit, reading may block for drainMs in total: only an escaped holder of the pipe can stall it.
  const reader = child.stdout.getReader();
  let drainLeft = spec.drainMs ?? 1000;
  const over = gone.then(() => null, () => null);
  const read = async () => {
    const next = reader.read();
    if (!exited) {
      const first = await Promise.race([next, over]);
      if (first !== null) return first;
    }
    const started = performance.now();
    let timer: ReturnType<typeof setTimeout> | undefined;
    const result = await Promise.race([
      next,
      new Promise<null>((done) => timer = setTimeout(() => done(null), Math.max(drainLeft, 0))),
    ]);
    clearTimeout(timer);
    drainLeft -= performance.now() - started;
    return result;
  };

  const stderr = child.stderr.getReader();
  let tail = new Uint8Array(0);
  const stderrDone = (async () => {
    for (;;) {
      const { value, done } = await stderr.read();
      if (done) return;
      const joined = new Uint8Array(tail.length + value.length);
      joined.set(tail);
      joined.set(value, tail.length);
      tail = joined.slice(-STDERR_TAIL_BYTES);
    }
  })().catch(() => {});

  let buffer = new Uint8Array(0);
  for (;;) {
    const chunk = await read();
    if (chunk === null || chunk.done) break;
    if (violation !== null || failure !== null) continue; // keep the pipe empty until the process is gone
    const joined = new Uint8Array(buffer.length + chunk.value.length);
    joined.set(buffer);
    joined.set(chunk.value, buffer.length);
    let start = 0;
    for (let at = joined.indexOf(10); at >= 0 && violation === null; at = joined.indexOf(10, start)) {
      await onLine(joined.subarray(start, at));
      start = at + 1;
    }
    buffer = joined.slice(start);
    if (buffer.length > MAX_LINE_BYTES && violation === null) await violate("line_too_long", lines.lines + 1);
  }
  await reader.cancel().catch(() => {});

  const status = await gone;
  clearInterval(timeout);
  clearTimeout(grace);
  cancel?.removeEventListener("abort", onCancel);
  spec.kill?.removeEventListener("abort", kill);
  // A killed worker may leave half a line; a worker that exited by itself may not.
  if (buffer.length > 0 && status.signal === null && violation === null && failure === null) await onLine(buffer);
  clearTimeout(flushTimer);
  // The last metrics event is stored before the terminal one.
  if (metrics.pending !== null) await deliver(metrics.pending);
  await queue;
  let timer: ReturnType<typeof setTimeout> | undefined;
  await Promise.race([stderrDone, new Promise<void>((done) => timer = setTimeout(done, spec.drainMs ?? 1000))]);
  clearTimeout(timer);
  await stderr.cancel().catch(() => {});

  if (failure !== null) {
    return { ok: false, error: { code: "unavailable", message: "a worker event could not be stored" } };
  }
  return {
    ok: true,
    value: {
      spawnError: false,
      exitCode: status.signal === null ? status.code : null,
      signal: status.signal,
      timedOut,
      killed,
      terminal,
      violation,
      stderrFingerprint: tail.length === 0 ? null : await fingerprint(new TextDecoder().decode(tail)),
      slotDirty,
    },
  };
}

export type Outcome = {
  readonly state: "succeeded" | "nonconverged" | "failed" | "cancelled" | "interrupted";
  readonly code: string | null;
};

export type Facts = {
  readonly oomCounterRose: boolean;
  readonly overOutput: boolean;
  readonly cancelRequested: boolean;
};

function classify(run: WorkerRun, facts: Omit<Facts, "cancelRequested">): Outcome {
  const { terminal, signal } = run;
  if (run.timedOut || signal === "SIGXCPU") return { state: "interrupted", code: "wall_timeout" };
  if (facts.overOutput || signal === "SIGXFSZ") return { state: "failed", code: "disk_exceeded" };
  if (signal === "SIGKILL" && !run.killed && terminal === null && facts.oomCounterRose) {
    return { state: "failed", code: "oom_killed" };
  }
  if (run.violation !== null) return { state: "failed", code: "protocol_violation" };
  if (run.exitCode === 101) return { state: "failed", code: "worker_trap" };
  if (run.spawnError) return { state: "failed", code: "start_failed" };
  if (terminal === null) {
    if (signal === null) return { state: "failed", code: "protocol_violation" };
    return { state: "interrupted", code: "worker_killed" };
  }
  // Nobody asked for a cancel: `outcomeOf` has answered every run where somebody did.
  if (terminal.outcome === "cancelled") return { state: "failed", code: "protocol_violation" };
  return { state: terminal.outcome, code: terminal.error?.code ?? null };
}

export function outcomeOf(run: WorkerRun, facts: Facts): Outcome {
  return facts.cancelRequested ? { state: "cancelled", code: null } : classify(run, facts);
}
