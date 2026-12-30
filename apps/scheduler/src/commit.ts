// The only way a supervised attempt becomes terminal: files first, then one transaction (FR-407).
import type { AttemptState, ResultManifest, Validity } from "@bstudio/contracts";
import { lowerValidity } from "@bstudio/domain-core/attempt";
import { sha256Hex } from "@bstudio/domain-core/base";
import { type Config, DTYPE_BYTES, type Log, lockStoreShared, placeFile, type Sql, type Tx } from "@bstudio/server-kit";
import type { Checkpoint } from "./crash.ts";
import type { WorkerResult } from "./supervisor.ts";
import { verifyArtifacts, type VerifyError } from "./verify.ts";

export type CommitDeps = {
  readonly sql: Sql;
  readonly config: Config;
  readonly log: Log;
  readonly checkpoint: Checkpoint;
};

type To = "succeeded" | "nonconverged" | "failed" | "cancelled" | "interrupted";

const CEILING: Readonly<Partial<Record<AttemptState, Partial<Record<To, Validity>>>>> = {
  starting: { failed: "invalid" },
  running: { nonconverged: "partial", failed: "invalid", interrupted: "invalid" },
  finalizing: { succeeded: "accepted", failed: "invalid" },
  cancelling: { cancelled: "partial" },
};

/** The best validity a commit may store. Any other pair of states is a bug and throws before SQL. */
export function ceiling(from: AttemptState, to: To): Validity {
  const found = CEILING[from]?.[to];
  if (found === undefined) throw new Error(`no commit from ${from} to ${to}`);
  return found;
}

const workDirOf = (deps: CommitDeps, attemptId: string) => `${deps.config.workDir}/${attemptId}`;

async function removeWorkDir(deps: CommitDeps, attemptId: string): Promise<void> {
  try {
    await Deno.remove(workDirOf(deps, attemptId), { recursive: true });
  } catch (e) {
    if (!(e instanceof Deno.errors.NotFound)) throw e;
  }
}

type Row = { state: AttemptState; job_id: string; action: string; config: Uint8Array; config_sha256: string };

async function load(sql: Sql, attemptId: string): Promise<Row | undefined> {
  const rows = await sql<Row[]>`
    select a.state, a.job_id, r.action, r.config, r.config_sha256
      from app.attempts a join app.jobs j on j.id = a.job_id join app.recipe_revisions r on r.id = j.recipe_id where a.id = ${attemptId}`;
  return rows[0];
}

type File = {
  readonly name: string;
  readonly kind: string;
  readonly path: string;
  readonly sha256: string;
  readonly bytes: number;
};

/** What of a verified output is stored, in digest order so two commits lock the same rows in the same order. */
async function keptFiles(outDir: string, manifest: ResultManifest, to: To, digest: string): Promise<File[]> {
  const listed = manifest.artifacts.map((a) => ({
    name: a.path,
    kind: a.kind,
    path: `${outDir}/${a.path}`,
    sha256: a.sha256,
    bytes: a.bytes,
  }));
  if (to === "interrupted") return [];
  const path = `${outDir}/manifest.json`;
  const files = to === "failed" ? listed.filter((f) => f.name === "diagnostics.jsonl") : [
    ...listed,
    { name: "manifest.json", kind: "manifest", path, sha256: digest, bytes: (await Deno.lstat(path)).size },
  ];
  return files.sort((a, b) => a.sha256 < b.sha256 ? -1 : a.sha256 > b.sha256 ? 1 : 0);
}

/** The file's bytes, with the C04 point before the first read: a change there must be caught by the digest. */
function source(path: string, checkpoint: Checkpoint): ReadableStream<Uint8Array> {
  let file: Deno.FsFile | null = null;
  return new ReadableStream<Uint8Array>({
    async pull(controller) {
      if (file === null) {
        checkpoint("C04");
        file = await Deno.open(path);
      }
      const buffer = new Uint8Array(1024 * 1024);
      const n = await file.read(buffer);
      if (n === null) {
        file.close();
        controller.close();
      } else {
        controller.enqueue(buffer.subarray(0, n));
      }
    },
    cancel() {
      file?.close();
    },
  }, { highWaterMark: 0 });
}

class Moved extends Error {}
class BadFile extends Error {
  constructor(readonly file: File) {
    super("a file changed after it was verified");
  }
}

type Attempted = {
  readonly from: AttemptState;
  readonly to: To;
  readonly code: string | null;
  readonly manifest: ResultManifest | null;
  readonly files: readonly File[];
};

/** One transaction: files into the store, then the terminal state with its artifacts and event. */
async function write(attemptId: string, result: WorkerResult, deps: CommitDeps, a: Attempted): Promise<Validity> {
  const top = ceiling(a.from, a.to);
  const validity = a.manifest === null ? top : lowerValidity(top, a.manifest.validity);
  await deps.sql.begin(async (tx: Tx) => {
    await lockStoreShared(tx);
    const placed = [];
    for (const file of a.files) {
      const put = await placeFile(tx, deps.config.dataDir, source(file.path, deps.checkpoint), file);
      if (!put.ok) throw new BadFile(file);
      deps.checkpoint("C05");
      placed.push({ file, blocks: put.value.blocks });
    }
    const updated = await tx<{ seq: number }[]>`
      update app.attempts set state = ${a.to}, validity = ${validity}, error_code = ${a.code}, wall_ms = ${result.wallMs}, rss_peak_mib = ${result.rssPeakMib}, finished_at = clock_timestamp(), seq = seq + 1 where id = ${attemptId} and state = ${a.from} returning seq`;
    if (updated.length === 0) throw new Moved();
    for (const { file, blocks } of placed) {
      const meta = a.manifest?.artifacts.find((m) => m.path === file.name);
      const array = meta !== undefined && meta.dtype !== "";
      // Verified to end with exactly the payload, so the offset follows from the manifest.
      const offset = array ? file.bytes - meta.shape.reduce((n, d) => n * d, DTYPE_BYTES[meta.dtype as keyof typeof DTYPE_BYTES]) : null;
      await tx`
        insert into app.artifacts (attempt_id, name, kind, sha256, bytes, block_sha256, dtype, shape, payload_offset, units, validity)
        values (${attemptId}, ${file.name}, ${file.kind}, ${file.sha256}, ${file.bytes}, ${blocks}, ${array ? meta.dtype : null},
          ${array ? [...meta.shape] : null}, ${offset}, ${array ? meta.units : null}, ${validity})`;
    }
    const body = { type: "terminal", state: a.to, validity, code: a.code };
    await tx`insert into app.events (attempt_id, seq, kind, body) values (${attemptId}, ${updated[0].seq}, 'terminal', ${tx.json(body)}::jsonb)`;
    deps.checkpoint("C06");
  });
  return validity;
}

function logIntegrity(deps: CommitDeps, attemptId: string, e: Pick<VerifyError, "kind" | "expected" | "actual">) {
  deps.log({
    event: "artifact_integrity_failed",
    kind: e.kind,
    expected: e.expected.slice(0, 12),
    actual: e.actual.slice(0, 12),
    attempt_id: attemptId,
  });
}

export async function commit(
  attemptId: string,
  result: WorkerResult,
  deps: CommitDeps,
): Promise<"committed" | "stale"> {
  const stale = () => {
    deps.log({ event: "stale_commit_rejected", attempt_id: attemptId });
    return "stale" as const;
  };
  const row = await load(deps.sql, attemptId);
  if (row === undefined) return stale();

  let from = row.state;
  let to: To = result.state;
  let code = result.code;
  if (to === "succeeded") {
    const moved = await deps.sql`update app.attempts set state = 'finalizing' where id = ${attemptId} and state = 'running' returning state`;
    if (moved.length === 1) {
      from = "finalizing";
      deps.log({ event: "attempt_state", from: "running", to: "finalizing", attempt_id: attemptId });
      deps.checkpoint("C03");
    } else {
      from = (await load(deps.sql, attemptId))?.state ?? from;
      if (from !== "cancelling") return stale();
    }
  }
  // `finalizing` belongs to the commit that set it; any other result for such a row is stale.
  if (from === "finalizing" && result.state !== "succeeded") return stale();
  if (from === "cancelling") [to, code] = ["cancelled", null];
  if (CEILING[from]?.[to] === undefined) return stale();

  let manifest: ResultManifest | null = null;
  let files: File[] = [];
  // No manifest, nothing stored; `succeeded` without one is a failure of the check below.
  const digest = result.terminal?.manifest_sha256 ?? null;
  let broken = false;
  if (result.terminal !== null && (digest !== null || to === "succeeded")) {
    deps.log({ event: "step", step: "verify", attempt_id: attemptId });
    const definition = JSON.parse(new TextDecoder().decode(row.config)).definition as { kind?: string } | undefined;
    const verified = await verifyArtifacts(result.outDir, result.terminal, {
      configSha256: row.config_sha256,
      action: row.action,
      definitionKind: definition?.kind,
    });
    if (verified.ok) {
      manifest = verified.value;
      files = await keptFiles(result.outDir, manifest, to, digest!);
    } else {
      logIntegrity(deps, attemptId, verified.error);
      broken = true;
    }
  }

  const fail = (): Attempted => ({
    from,
    to: from === "cancelling" ? "cancelled" : "failed",
    code: from === "cancelling" ? null : "artifact_mismatch",
    manifest: null,
    files: [],
  });
  let attempted: Attempted = broken ? fail() : { from, to, code, manifest, files };

  for (;;) {
    try {
      deps.log({ event: "step", step: "commit", attempt_id: attemptId });
      await write(attemptId, result, deps, attempted);
      break;
    } catch (e) {
      if (e instanceof BadFile) {
        const actual = await Deno.readFile(e.file.path).then(sha256Hex);
        logIntegrity(deps, attemptId, { kind: e.file.kind, expected: e.file.sha256, actual });
        attempted = fail();
        continue;
      }
      if (!(e instanceof Moved)) throw e;
      // Only a cancel may have moved it: run once more as that cancel.
      const now = (await load(deps.sql, attemptId))?.state;
      if (now !== "cancelling" || attempted.from === "cancelling") return stale();
      from = "cancelling";
      attempted = { ...attempted, from, to: "cancelled", code: null };
      if (broken) attempted = fail();
      // A run that was `failed` kept only diagnostics; a cancel keeps everything.
      else if (manifest !== null) attempted = { ...attempted, files: await keptFiles(result.outDir, manifest, "cancelled", digest!) };
    }
  }
  deps.checkpoint("C07");
  deps.log({
    event: "attempt_terminal",
    from: attempted.from,
    to: attempted.to,
    outcome: attempted.to,
    code: attempted.code,
    wall_ms: result.wallMs,
    rss_peak_mib: result.rssPeakMib,
    attempt_id: attemptId,
    job_id: row.job_id,
  });
  await removeWorkDir(deps, attemptId);
  return "committed";
}

/** Ends one attempt whose staging, run or commit broke, without touching any other. */
export async function abandon(attemptId: string, deps: CommitDeps): Promise<void> {
  const rows = await deps.sql`
    with dead as (update app.attempts set state = case when state = 'cancelling' then 'cancelled' else 'failed' end, validity = 'invalid', error_code = 'commit_failed',
        finished_at = clock_timestamp(), seq = seq + 1 where id = ${attemptId} and state in ('starting','running','cancelling','finalizing') returning id, seq, state)
    insert into app.events (attempt_id, seq, kind, body)
    select id, seq, 'terminal', jsonb_build_object('type','terminal','state',state,'validity','invalid','code','commit_failed') from dead returning attempt_id, body->>'state' as state`;
  if (rows.length > 0) {
    const to = rows[0].state as string;
    deps.log({
      event: "attempt_terminal",
      from: "live",
      to,
      outcome: to,
      code: "commit_failed",
      wall_ms: null,
      rss_peak_mib: null,
      attempt_id: attemptId,
    });
  }
  await removeWorkDir(deps, attemptId);
}
