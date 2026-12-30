// Thin host of the probe worker: one run, checked line by line, its files verified and stored.
// Plan 04 writes the real scheduler; this proves the bytes survive process, store and decode.
import { validateContract, type WorkerEvent } from "@bstudio/contracts";
import { err, logLine, ok, sha256Hex, type DomainError, type Result, type Sha256Hex } from "@bstudio/domain-core";

export type Stored = { readonly name: string; readonly sha256: string; readonly bytes: number; readonly path: string };
export type ProbeRun = {
  readonly outcome: "succeeded" | "nonconverged" | "failed" | "cancelled" | "interrupted";
  readonly errorCode: string | null;
  readonly exitCode: number;
  readonly events: readonly WorkerEvent[];
  readonly stored: readonly Stored[];
};
export type Classified = {
  outcome: ProbeRun["outcome"];
  errorCode: string | null;
  events: readonly WorkerEvent[];
  manifestSha256: Sha256Hex | null;
};

const MAX_LINE_BYTES = 262144;
const MEMORY_BUDGET_MIB = 2048;
const ENGINE_VERSION = "0.1.0";
const SHA256 = /^[0-9a-f]{64}$/;

type Terminal = {
  type: "terminal";
  seq: number;
  outcome: "succeeded" | "nonconverged" | "failed" | "cancelled";
  error: { code: string } | null;
  manifest_sha256: string | null;
};
type Manifest = { artifacts: { name: string; path: string; sha256: string; bytes: number }[] };

/** The line as an event or a terminal, or null when it breaks the protocol. */
function parseLine(line: string): WorkerEvent | Terminal | null {
  if (new TextEncoder().encode(line).length > MAX_LINE_BYTES) return null;
  let value: unknown;
  try {
    value = JSON.parse(line);
  } catch {
    return null;
  }
  if (!validateContract("protocol", value).ok) return null;
  const type = (value as { type: string }).type;
  return type === "event" || type === "terminal" ? value as WorkerEvent | Terminal : null;
}

/** Decision P5: what the lines, the exit code, the signal and the timer together mean. */
export function classify(lines: readonly string[], exit: number, signal: string | null, timedOut: boolean): Classified {
  const events: WorkerEvent[] = [];
  let terminal: Terminal | null = null;
  let broken = false;
  for (const [index, line] of lines.entries()) {
    const message = parseLine(line);
    if (message === null || terminal !== null || message.seq !== index + 1) {
      broken = true;
      break;
    }
    if (message.type === "terminal") terminal = message;
    else events.push(message);
  }
  const ended = (outcome: ProbeRun["outcome"], errorCode: string | null): Classified =>
    ({ outcome, errorCode, events, manifestSha256: null });
  if (timedOut || signal !== null) return ended("interrupted", null);
  if (exit === 101) return ended("failed", "worker_trap");
  // A terminal line comes with exit 0; the exit code alone never means success.
  if (broken || terminal === null || exit !== 0) return ended("failed", "protocol_violation");
  return {
    outcome: terminal.outcome,
    errorCode: terminal.error?.code ?? null,
    events,
    manifestSha256: terminal.manifest_sha256 as Sha256Hex | null,
  };
}

const integrity = (message: string) => err<DomainError>({ code: "integrity", message });

/** Writes under objects/<first 2 hex>/<sha256> by temporary name, fsync and rename (D4). */
async function store(storeDir: string, sha256: string, data: Uint8Array): Promise<string> {
  const directory = `${storeDir}/objects/${sha256.slice(0, 2)}`;
  await Deno.mkdir(directory, { recursive: true });
  const temporary = `${directory}/.tmp-${crypto.randomUUID()}`;
  const file = await Deno.open(temporary, { write: true, createNew: true });
  try {
    for (let at = 0; at < data.length;) at += await file.write(data.subarray(at));
    await file.sync();
  } finally {
    file.close();
  }
  const path = `${directory}/${sha256}`;
  await Deno.rename(temporary, path);
  return path;
}

/** Recomputes every digest (D7) before anything is stored. */
export async function verifyAndStore(outDir: string, manifestSha256: Sha256Hex, storeDir: string): Promise<Result<readonly Stored[], DomainError>> {
  const files: { name: string; sha256: string; data: Uint8Array }[] = [];
  try {
    const manifestBytes = await Deno.readFile(`${outDir}/manifest.json`);
    if (await sha256Hex(manifestBytes) !== manifestSha256) return integrity("manifest digest differs");
    const manifest: unknown = JSON.parse(new TextDecoder("utf-8", { fatal: true }).decode(manifestBytes));
    if (!validateContract("manifest", manifest).ok) return integrity("manifest breaks its contract");
    for (const artifact of (manifest as Manifest).artifacts) {
      const data = await Deno.readFile(`${outDir}/${artifact.path}`);
      if (data.length !== artifact.bytes || await sha256Hex(data) !== artifact.sha256) {
        return integrity(`artifact ${artifact.name} differs from the manifest`);
      }
      files.push({ name: artifact.name, sha256: artifact.sha256, data });
    }
    files.push({ name: "manifest", sha256: manifestSha256, data: manifestBytes });
  } catch (error) {
    if (error instanceof Deno.errors.NotFound) return integrity("an output file is missing");
    if (error instanceof SyntaxError || error instanceof TypeError) return integrity("manifest is not UTF-8 JSON");
    throw error;
  }
  const stored: Stored[] = [];
  for (const { name, sha256, data } of files) {
    stored.push({ name, sha256, bytes: data.length, path: await store(storeDir, sha256, data) });
  }
  return ok(stored);
}

/** Reads a stored object back and hashes it again. */
export async function readStored(storeDir: string, sha256: string, attemptId: string): Promise<Result<Uint8Array, DomainError>> {
  if (!SHA256.test(sha256)) return err({ code: "validation", message: "not a SHA-256" });
  let data: Uint8Array;
  try {
    data = await Deno.readFile(`${storeDir}/objects/${sha256.slice(0, 2)}/${sha256}`);
  } catch (error) {
    if (error instanceof Deno.errors.NotFound) return err({ code: "not_found", message: "no such object" });
    throw error;
  }
  const actual = await sha256Hex(data);
  if (actual !== sha256) {
    console.log(logLine(
      "error",
      "artifact_integrity_failed",
      { attempt_id: attemptId, expected: sha256.slice(0, 12), actual: actual.slice(0, 12) },
      { ts: new Date().toISOString(), service: "engine", version: ENGINE_VERSION, trace_id: attemptId },
    ));
    return integrity("stored object differs from its digest");
  }
  return ok(data);
}

type Exit = { stdout: Uint8Array; code: number; signal: string | null; timedOut: boolean };

/** Starts the worker with no shell and no environment, sends one request and waits. */
async function execute(binary: string, inDir: string, outDir: string, request: string, timeoutMs: number): Promise<Exit> {
  const child = new Deno.Command(binary, {
    args: ["worker", "--in", inDir, "--out", outDir],
    clearEnv: true,
    stdin: "piped",
    stdout: "piped",
    stderr: "null",
  }).spawn();
  let timedOut = false;
  const timer = setTimeout(() => {
    timedOut = true;
    child.kill("SIGKILL");
  }, timeoutMs);
  try {
    const output = child.output();
    const writer = child.stdin.getWriter();
    // A worker that is already gone closes the pipe; its exit says what happened.
    await writer.write(new TextEncoder().encode(request)).then(() => writer.close()).catch(() => {});
    const done = await output;
    return { stdout: done.stdout, code: done.code, signal: done.signal, timedOut };
  } finally {
    clearTimeout(timer);
  }
}

export async function runProbe(o: { binary: string; config: Uint8Array; storeDir: string; timeoutMs: number }): Promise<Result<ProbeRun, DomainError>> {
  const root = await Deno.makeTempDir({ prefix: "bstudio-probe-" });
  try {
    const inDir = `${root}/in`;
    const outDir = `${root}/out`;
    await Deno.mkdir(inDir);
    await Deno.mkdir(outDir);
    await Deno.writeFile(`${inDir}/config.json`, o.config);
    const request = JSON.stringify({
      protocol: "1.0",
      type: "request",
      request_id: crypto.randomUUID(),
      action: "run",
      job_id: crypto.randomUUID(),
      attempt_id: crypto.randomUUID(),
      config_ref: "config.json",
      config_sha256: await sha256Hex(o.config),
      inputs: [],
      memory_budget_mib: MEMORY_BUDGET_MIB,
    }) + "\n";
    let exit: Exit;
    try {
      exit = await execute(o.binary, inDir, outDir, request, o.timeoutMs);
    } catch (error) {
      if (!(error instanceof Deno.errors.NotFound || error instanceof Deno.errors.PermissionDenied)) throw error;
      return err({ code: "unavailable", message: "the worker binary cannot be started" });
    }
    const lines = new TextDecoder().decode(exit.stdout).split("\n");
    if (lines.at(-1) === "") lines.pop();
    const { manifestSha256, outcome, errorCode, events } = classify(lines, exit.code, exit.signal, exit.timedOut);
    let stored: readonly Stored[] = [];
    if (manifestSha256 !== null) {
      const result = await verifyAndStore(outDir, manifestSha256, o.storeDir);
      if (!result.ok) return result;
      stored = result.value;
    }
    return ok({ outcome, errorCode, exitCode: exit.code, events, stored });
  } finally {
    await Deno.remove(root, { recursive: true });
  }
}
