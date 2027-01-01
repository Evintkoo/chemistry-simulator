// Stages one claimed attempt into its work directory, runs its worker and says how it ended.
import type { Config, Engine, Log, Sql } from "@bstudio/server-kit";
import { appendEvent, liveControlPath, openVerified } from "@bstudio/server-kit";
import { fingerprint, sha256Hex } from "@bstudio/domain-core/base";
import { start } from "./claim.ts";
import type { Checkpoint } from "./crash.ts";
import { type Live, liveLimits, startLive } from "./live.ts";
import { isGone, limitArgv, reapSlot, slotId, spawnOptions } from "./limits.ts";
import { type Outcome, outcomeOf, runWorker, type TerminalLine, type WorkerEvent, type WorkerRun } from "./run-worker.ts";

export type Claim = {
  readonly attemptId: string;
  readonly jobId: string;
  readonly edition: "materials" | "quantum";
  readonly memoryBudgetMib: number;
};

export type Deps = {
  readonly sql: Sql;
  readonly config: Config;
  readonly log: Log;
  readonly engines: readonly Engine[];
  readonly checkpoint: Checkpoint;
  /** Which worker uid runs this attempt. */
  readonly slot: number;
  readonly pollMs: number;
  readonly oomEventsPath: string;
  /** Shortens the absolute limit of a live run (12 h); for tests. */
  readonly liveMaxMs?: number;
};

export const POLL_MS = 500;
/** `frame.bin` and `frame.tmp`, 2 MiB each, with room to spare. */
const LIVE_DIR_BYTES = 8 * 1024 * 1024;

const exists = (path: string) => Deno.stat(path).then(() => true, () => false);
export const OOM_EVENTS_PATH = "/sys/fs/cgroup/memory.events";

export type WorkerResult = Outcome & {
  readonly outDir: string;
  readonly terminal: TerminalLine | null;
  readonly wallMs: number;
  readonly rssPeakMib: number | null;
};

/** The `oom_kill` counter of a cgroup v2 `memory.events` file. */
export function parseOomKills(text: string): number {
  return Number(/^oom_kill ([0-9]+)$/m.exec(text)?.[1] ?? 0);
}

/** Peak resident set in MiB from `/proc/<pid>/status`; null when the line is gone (a zombie). */
export function parseVmHwm(text: string): number | null {
  const kib = /^VmHWM:\s+([0-9]+) kB$/m.exec(text)?.[1];
  return kib === undefined ? null : Math.ceil(Number(kib) / 1024);
}

/** A file of /proc goes with its process: not found before the open, ESRCH when it is reaped before the read. */
export async function readOr(file: string | Deno.FsFile, fallback: string): Promise<string> {
  try {
    if (typeof file === "string") return await Deno.readTextFile(file);
    const buffer = new Uint8Array(64 * 1024); // more than a /proc status file holds
    return new TextDecoder().decode(buffer.subarray(0, await file.read(buffer) ?? 0));
  } catch (e) {
    if (isGone(e)) return fallback;
    throw e;
  }
}

/** For a file or folder that may go while we look: gone counts nothing, every other failure is passed on. */
function nothingIfGone(e: unknown): 0 {
  if (!(e instanceof Deno.errors.NotFound)) throw e;
  return 0;
}

/**
 * Bytes of every regular file below `dir`; links are not followed. The worker renames and deletes while we look:
 * an entry that is gone counts nothing and the walk goes on. See `limitArgv` for what a walk cannot see.
 */
export async function directoryBytes(dir: string): Promise<number> {
  let total = 0;
  try {
    for await (const entry of Deno.readDir(dir)) {
      const path = `${dir}/${entry.name}`;
      if (entry.isDirectory) total += await directoryBytes(path);
      else if (entry.isFile) total += await Deno.lstat(path).then((info) => info.size, nothingIfGone);
    }
  } catch (e) {
    nothingIfGone(e); // `dir` itself is gone
  }
  return total;
}

/**
 * A process of the slot survived `reapSlot`. The caller abandons the attempt, which stores none of its files, and
 * never uses the slot again.
 */
export class SlotNotEmpty extends Error {
  constructor(readonly slot: number) {
    super(`slot ${slot} could not be emptied`);
  }
}

/** A staged input that is missing, unsafe or does not match its digests. */
class InputError extends Error {}

type ArtifactRow = { name: string; sha256: string; bytes: number; block_sha256: string[] };
export type InputRef = { name: string; ref: string; sha256: string };
type RecipeInput = { name: string; attemptId: string };

async function copyVerified(dataDir: string, row: ArtifactRow, path: string): Promise<void> {
  const opened = await openVerified(dataDir, row.sha256, row.block_sha256, 0, row.bytes);
  if (!opened.ok) throw new InputError(row.name);
  const file = await Deno.open(path, { write: true, createNew: true, mode: 0o440 });
  await opened.value.pipeTo(file.writable); // closes the file
}

/** Copies the manifest of `attemptId` and every file it lists into `dir`. */
async function stageInput(deps: Deps, attemptId: string, dir: string): Promise<string> {
  const rows = await deps.sql<ArtifactRow[]>`
    select name, sha256, bytes, block_sha256 from app.artifacts where attempt_id = ${attemptId}`;
  const byName = new Map(rows.map((r) => [r.name, r]));
  const manifest = byName.get("manifest.json");
  if (manifest === undefined) throw new InputError("manifest.json");
  await Deno.mkdir(dir);
  await copyVerified(deps.config.dataDir, manifest, `${dir}/manifest.json`);
  const listed = JSON.parse(await Deno.readTextFile(`${dir}/manifest.json`)) as { artifacts: { path: string }[] };
  for (const { path } of listed.artifacts) {
    const row = byName.get(path); // names in the table cannot hold a slash or be `..`
    if (row === undefined) throw new InputError(path);
    await copyVerified(deps.config.dataDir, row, `${dir}/${path}`);
  }
  return manifest.sha256;
}

/** The C2 `run` request; an export's REPLAY.md prints the same one. */
export function runRequest(o: {
  jobId: string;
  attemptId: string;
  configSha256: string;
  inputs: readonly InputRef[];
  memoryBudgetMib: number;
}) {
  return {
    protocol: "1.0",
    type: "request",
    request_id: o.attemptId,
    action: "run",
    job_id: o.jobId,
    attempt_id: o.attemptId,
    config_ref: "config.json",
    config_sha256: o.configSha256,
    inputs: o.inputs,
    memory_budget_mib: o.memoryBudgetMib,
  };
}

export type Stage = {
  readonly attemptDir: string;
  readonly inDir: string;
  readonly outDir: string;
  readonly configSha256: string;
  readonly inputs: readonly InputRef[];
  readonly outputBytes: number;
  readonly wallLimitS: number;
};

type AttemptRow = {
  config: Uint8Array;
  config_sha256: string;
  inputs: RecipeInput[];
  estimate: { outputBytes: number; wallLimitS: number };
  resume_of: string | null;
};

/** Gives `path` to root and `gid`, read-only; directories first get their children, then lose `w`. */
async function seal(path: string, gid: number): Promise<void> {
  const info = await Deno.lstat(path);
  if (info.isDirectory) {
    for await (const entry of Deno.readDir(path)) await seal(`${path}/${entry.name}`, gid);
  }
  await Deno.chown(path, 0, gid);
  await Deno.chmod(path, info.isDirectory ? 0o550 : 0o440);
}

/** `{work}/{attempt}/in` (config and inputs, read-only) and `out` (the worker's only writable path). */
export async function stage(claim: Claim, deps: Deps): Promise<Stage> {
  const [row] = await deps.sql<AttemptRow[]>`
    select r.config, r.config_sha256, r.inputs, r.estimate, a.resume_of
      from app.attempts a join app.jobs j on j.id = a.job_id join app.recipe_revisions r on r.id = j.recipe_id
     where a.id = ${claim.attemptId}`;
  if (row === undefined) throw new InputError("attempt");
  const attemptDir = `${deps.config.workDir}/${claim.attemptId}`;
  const inDir = `${attemptDir}/in`;
  const outDir = `${attemptDir}/out`;
  const id = slotId(deps.slot);
  await Deno.mkdir(attemptDir);
  await Deno.chown(attemptDir, 0, id);
  await Deno.chmod(attemptDir, 0o750);
  await Deno.mkdir(inDir);
  await Deno.mkdir(outDir);
  await Deno.chmod(outDir, 0o700);
  await Deno.chown(outDir, id, id);
  if (await sha256Hex(row.config) !== row.config_sha256) throw new InputError("config.json");
  await Deno.writeFile(`${inDir}/config.json`, row.config, { createNew: true });

  const wanted: RecipeInput[] = [...row.inputs];
  if (row.resume_of !== null) wanted.push({ name: "previous", attemptId: row.resume_of });
  const inputs: InputRef[] = [];
  if (wanted.length > 0) await Deno.mkdir(`${inDir}/inputs`);
  for (const input of wanted) {
    if (!["previous", "run", "pristine", "vacancy", "scf"].includes(input.name)) throw new InputError("input name");
    const sha256 = await stageInput(deps, input.attemptId, `${inDir}/inputs/${input.name}`);
    inputs.push({ name: input.name, ref: `inputs/${input.name}/manifest.json`, sha256 });
  }
  await seal(inDir, id);
  return {
    attemptDir,
    inDir,
    outDir,
    configSha256: row.config_sha256,
    inputs,
    outputBytes: row.estimate.outputBytes,
    wallLimitS: row.estimate.wallLimitS,
  };
}

/** Stores one worker event; nothing is written when the attempt has already moved on. */
export async function storeEvent(sql: Sql, attemptId: string, event: WorkerEvent): Promise<void> {
  await sql.begin(async (tx) => {
    const live = ["running", "cancelling"] as const;
    if (event.kind === "phase") {
      const [row] = await tx<{ state: string }[]>`select state from app.attempts where id = ${attemptId} for update`;
      await appendEvent(tx, attemptId, live, "phase", { type: "phase", phase: event.phase, state: row.state });
    } else if (event.kind === "metrics") {
      const { step, total, values } = event;
      await appendEvent(tx, attemptId, live, "metrics", { type: "metrics", step, total, values });
    } else {
      await appendEvent(tx, attemptId, live, "warning", { type: "warning", code: event.code });
    }
  });
}

export async function supervise(claim: Claim, deps: Deps): Promise<WorkerResult> {
  const started = performance.now();
  const outDir = `${deps.config.workDir}/${claim.attemptId}/out`;
  const ended = (outcome: Outcome, terminal: TerminalLine | null = null, rss: number | null = null): WorkerResult => ({
    ...outcome,
    outDir,
    terminal,
    wallMs: Math.round(performance.now() - started),
    rssPeakMib: rss,
  });

  let staged: Stage;
  try {
    deps.log({ event: "step", step: "stage", attempt_id: claim.attemptId });
    staged = await stage(claim, deps);
  } catch (e) {
    if (e instanceof InputError) return ended({ state: "failed", code: "input_integrity" });
    throw e;
  }
  const engine = deps.engines.find((x) => x.edition === claim.edition);
  if (engine === undefined) return ended({ state: "failed", code: "start_failed" });

  const state = await start(deps.sql, claim.attemptId);
  if (state === "cancelling") return ended({ state: "cancelled", code: null });
  // `lost`: the row moved on; commit finds that and stores nothing.
  if (state === "lost") return ended({ state: "failed", code: "start_failed" });
  deps.log({ event: "attempt_state", from: "starting", to: "running", attempt_id: claim.attemptId });
  await deps.sql.begin((tx) =>
    appendEvent(tx, claim.attemptId, ["running"], "phase", { type: "phase", phase: "running", state: "running" })
  );

  const oomBefore = parseOomKills(await readOr(deps.oomEventsPath, ""));
  const cancel = new AbortController();
  const kill = new AbortController();
  let overOutput = false;
  let cancelRequested = false;
  let waiting = false; // another run is queued: an unwatched live run then has 2 s, not 10
  let pid: number | null = null;
  let rss: number | null = null;
  let pollError: unknown = null;
  let timer: ReturnType<typeof setTimeout> | undefined;
  let done = false;
  let polling = Promise.resolve();

  const poll = async () => {
    const [row] = await deps.sql<{ requested: boolean; waiting: boolean }[]>`
      select cancel_requested_at is not null as requested,
             exists (select 1 from app.attempts where state = 'queued') as waiting
        from app.attempts where id = ${claim.attemptId}`;
    // A live attempt's row is never deleted; if it ever were, this throws and the run is abandoned.
    waiting = row.waiting;
    if (row.requested) {
      cancelRequested = true;
      cancel.abort();
    }
    // The live folder is outside `out` and its limit: a worker has no honest reason to fill it.
    if (
      await directoryBytes(staged.outDir) > staged.outputBytes ||
      (live !== null && await directoryBytes(liveDir) > LIVE_DIR_BYTES)
    ) {
      overOutput = true;
      kill.abort();
    }
    // Before the spawn and after the exit there is no such file, and the last reading stays.
    rss = parseVmHwm(await readOr(`/proc/${pid}/status`, "")) ?? rss;
  };
  const schedule = () => {
    timer = setTimeout(() => {
      polling = poll().catch((e) => {
        pollError = e;
        kill.abort();
      }).then(() => {
        if (!done) schedule();
      });
    }, deps.pollMs);
  };

  deps.log({ event: "step", step: "spawn", attempt_id: claim.attemptId });
  const command = [engine.path, "worker", "--in", staged.inDir, "--out", staged.outDir];
  // A run is live when it was submitted so (its control file exists) and the engine can show it.
  let live: Live | null = null;
  const liveDir = `${staged.attemptDir}/live`;
  if (engine.features.includes("live") && await exists(liveControlPath(deps.config.dataDir, claim.attemptId))) {
    const uid = slotId(deps.slot);
    await Deno.mkdir(liveDir);
    await Deno.chmod(liveDir, 0o700);
    await Deno.chown(liveDir, uid, uid);
    live = await startLive({
      dataDir: deps.config.dataDir,
      attemptId: claim.attemptId,
      uid,
      liveDir,
      inDir: staged.inDir,
      waiting: () => waiting,
    });
    command.push("--live", liveDir);
  }
  let ran;
  try {
    schedule();
    ran = await runWorker(
      {
        argv: limitArgv(
          { memoryBudgetMib: claim.memoryBudgetMib, outputBytes: staged.outputBytes, wallLimitS: staged.wallLimitS },
          command,
        ),
        options: spawnOptions(deps.slot, staged.attemptDir),
        request: runRequest({
          jobId: claim.jobId,
          attemptId: claim.attemptId,
          configSha256: staged.configSha256,
          inputs: staged.inputs,
          memoryBudgetMib: claim.memoryBudgetMib,
        }),
        jobId: claim.jobId,
        attemptId: claim.attemptId,
        timeoutMs: staged.wallLimitS * 1000,
        ...liveLimits(live, deps.liveMaxMs),
        inDir: staged.inDir,
        kill: kill.signal,
        onSpawn: (p) => pid = p,
        reap: () => reapSlot(deps.slot),
      },
      (event) => storeEvent(deps.sql, claim.attemptId, event),
      cancel.signal,
    );
  } finally {
    done = true;
    clearTimeout(timer);
    await polling;
    await live?.stop();
  }
  if (pollError !== null) throw pollError;
  if (!ran.ok) throw new Error(ran.error.message);
  const run: WorkerRun = ran.value;
  if (run.slotDirty) {
    deps.log({
      event: "worker_protocol_error",
      code: "slot_not_empty",
      fingerprint: await fingerprint(`slot ${deps.slot} not empty`),
      line: 0,
      attempt_id: claim.attemptId,
    });
    throw new SlotNotEmpty(deps.slot);
  }

  // Every process of the slot is gone: take the output back before reading it.
  await Deno.chown(staged.outDir, 0, 0);
  if (await directoryBytes(staged.outDir) > staged.outputBytes) overOutput = true;
  const [row] = await deps.sql<{ requested: boolean }[]>`
    select cancel_requested_at is not null as requested from app.attempts where id = ${claim.attemptId}`;
  cancelRequested ||= row.requested;

  if (run.violation !== null) {
    deps.log({ event: "worker_protocol_error", ...run.violation, attempt_id: claim.attemptId });
  }
  const outcome = outcomeOf(run, {
    oomCounterRose: parseOomKills(await readOr(deps.oomEventsPath, "")) > oomBefore,
    overOutput,
    cancelRequested,
  });
  return ended(outcome, run.terminal, rss);
}
