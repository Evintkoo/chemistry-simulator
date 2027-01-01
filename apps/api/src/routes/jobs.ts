import {
  API_PREFIX,
  type AttemptSnapshot,
  type AttemptState,
  type Edition,
  type JobListResponse,
  type JobResponse,
  type RerunRequest,
  type WaitingFor,
  LIVE_DEFAULT_SPEED,
  type SubmitJobRequest,
  type Validity,
} from "@bstudio/contracts";
import { fingerprint, sha256Hex } from "@bstudio/domain-core/base";
import { isTerminal } from "@bstudio/domain-core/attempt";
import { cancelAttempt, Refusal, refuse, type Sql, type Tx, writeLiveControl } from "@bstudio/server-kit";
import { type Ctx, type Deps, idempotencyKey, isUuid, type Mount, uuidParam } from "../app.ts";
import { jsonBody, optionalBody } from "../body.ts";
import { diskFreeBytes, readEngines } from "../capabilities.ts";
import { DISK_FLOOR_BYTES } from "./health.ts";
import { controlState } from "./live.ts";
import { decodeCursor, encodeCursor } from "./projects.ts";

export const MAX_QUEUED = 64;

type Q = Sql | Tx;

type SnapshotRow = {
  id: string;
  job_id: string;
  project_id: string;
  project_name: string;
  recipe_id: string;
  edition: Edition;
  action: string;
  attempt_no: number;
  state: AttemptState;
  validity: Validity | null;
  error_code: string | null;
  seq: number;
  progress: { step: number; total: number | null } | null;
  phase: string | null;
  created_at: Date;
  started_at: Date | null;
  finished_at: Date | null;
  resume_of: string | null;
  study_id: string | null;
  live: boolean;
  cursor_at: string;
};

const snapshot = (r: SnapshotRow): AttemptSnapshot => ({
  id: r.id,
  jobId: r.job_id,
  projectId: r.project_id,
  projectName: r.project_name,
  recipeId: r.recipe_id,
  edition: r.edition,
  action: r.action,
  attemptNo: r.attempt_no,
  state: r.state,
  validity: r.validity,
  errorCode: r.error_code,
  seq: r.seq,
  progress: r.progress === null ? null : { step: r.progress.step, total: r.progress.total },
  phase: r.phase,
  createdAt: r.created_at.toISOString(),
  startedAt: r.started_at?.toISOString() ?? null,
  finishedAt: r.finished_at?.toISOString() ?? null,
  resumeOf: r.resume_of,
  studyId: r.study_id,
  live: r.live,
});

// One statement, so state and seq agree. Projects in the bin are hidden.
const select = (q: Q) =>
  q`select a.id, a.job_id, j.project_id, p.name as project_name, j.recipe_id, p.edition, r.action, a.attempt_no, a.state, a.validity,
      a.error_code, a.seq, a.created_at, a.started_at, a.finished_at, a.resume_of, j.study_id, j.created_at::text as cursor_at,
      (select e.body from app.events e where e.attempt_id = a.id and e.kind = 'metrics' order by e.seq desc limit 1) as progress,
      (select e.body->>'phase' from app.events e where e.attempt_id = a.id and e.kind = 'phase' order by e.seq desc limit 1) as phase,
      exists (select 1 from app.events e where e.attempt_id = a.id and e.seq = 1 and e.body ? 'live') as live
    from app.attempts a join app.jobs j on j.id = a.job_id join app.projects p on p.id = j.project_id
    join app.recipe_revisions r on r.id = j.recipe_id
    where p.deleted_at is null`;

/**
 * Says what the queued snapshots wait for: the paused run if there is one, else the oldest started. `paused` is what
 * the scheduler last published for it.
 */
async function withWaiting(deps: Deps, snapshots: readonly AttemptSnapshot[]): Promise<void> {
  const queued = snapshots.filter((s) => s.state === "queued");
  if (queued.length === 0) return;
  const rows = await deps.sql<Omit<WaitingFor, "paused">[]>`
    select a.id as "attemptId", a.job_id as "jobId", j.project_id as "projectId", p.name as "projectName",
           p.edition, r.action, a.state
      from app.attempts a join app.jobs j on j.id = a.job_id join app.projects p on p.id = j.project_id
      join app.recipe_revisions r on r.id = j.recipe_id
     where a.state in ('starting','running','cancelling','finalizing') and p.deleted_at is null
     order by a.started_at, a.id`;
  const ahead: WaitingFor[] = [];
  for (const row of rows) {
    const control = await controlState(deps.config.dataDir, row.attemptId, row.state);
    ahead.push({ ...row, paused: control.paused });
  }
  const waitingFor = ahead.find((w) => w.paused) ?? ahead[0];
  if (waitingFor !== undefined) { for (const s of queued) s.waitingFor = waitingFor; }
}

export async function readSnapshot(q: Q, attemptId: string): Promise<AttemptSnapshot> {
  const [row] = await q<SnapshotRow[]>`${select(q)} and a.id = ${attemptId}`;
  if (row === undefined) refuse("not_found", "attempt not found");
  return snapshot(row);
}

export async function latestSnapshot(q: Q, jobId: string): Promise<AttemptSnapshot> {
  const [row] = await q<SnapshotRow[]>`${select(q)} and a.job_id = ${jobId} order by a.attempt_no desc limit 1`;
  if (row === undefined) refuse("not_found", "job not found");
  return snapshot(row);
}

/** Serialises every queue insert, so the bound cannot be passed by two submitters at once. */
export async function lockQueue(tx: Tx): Promise<void> {
  await tx`select pg_advisory_xact_lock(42001, 2)`;
}

const full = (limit: "queue_length" | "disk_low", message: string): never =>
  refuse("queue_full", message, [{ path: "", code: limit, message }]);

/** Call under the queue lock with the output estimate of each attempt about to be queued. */
export async function checkQueue(tx: Tx, dataDir: string, outputBytes: readonly number[]): Promise<void> {
  const [{ queued }] = await tx<{ queued: number }[]>`
    select count(*)::int as queued from app.attempts where state = 'queued'`;
  if (queued + outputBytes.length > MAX_QUEUED) full("queue_length", "the queue is full");
  const [{ reserved }] = await tx<{ reserved: number }[]>`
    select coalesce(sum((r.estimate->>'outputBytes')::bigint), 0)::bigint as reserved
      from app.attempts a join app.jobs j on j.id = a.job_id join app.recipe_revisions r on r.id = j.recipe_id
     where a.state in ('queued','starting','running','cancelling','finalizing')`;
  const free = await diskFreeBytes(dataDir);
  if (free - reserved - outputBytes.reduce((a, b) => a + b, 0) < DISK_FLOOR_BYTES) {
    full("disk_low", "not enough free disk space");
  }
}

async function queueAttempt(
  tx: Tx,
  attempt: { jobId: string; attemptNo: number; resumeOf: string | null; requestKey: string | null; live?: boolean },
): Promise<string> {
  const [{ id }] = await tx<{ id: string }[]>`
    insert into app.attempts (job_id, attempt_no, state, seq, resume_of, request_key)
    values (${attempt.jobId}, ${attempt.attemptNo}, 'queued', 1, ${attempt.resumeOf}, ${attempt.requestKey}) returning id`;
  await tx`insert into app.events (attempt_id, seq, kind, body)
    values (${id}, 1, 'phase', ${
    // `live` is kept here for the snapshot; the event stream leaves it out.
    tx.json({ type: "phase", phase: "queued", state: "queued", ...(attempt.live ? { live: true } : {}) })}::jsonb)`;
  return id;
}

/** One job with its first attempt. The caller holds the queue lock and has run `checkQueue`. */
export async function submitJob(
  tx: Tx,
  job: {
    projectId: string;
    recipeId: string;
    key: string;
    requestSha256: string;
    studyId?: string;
    studyIndex?: number;
    live?: boolean;
  },
): Promise<{ jobId: string; attemptId: string }> {
  const [{ id: jobId }] = await tx<{ id: string }[]>`
    insert into app.jobs (project_id, recipe_id, study_id, study_index, idempotency_key, request_sha256)
    values (${job.projectId}, ${job.recipeId}, ${job.studyId ?? null}, ${job.studyIndex ?? null}, ${job.key}, ${job.requestSha256}) returning id`;
  const attemptId = await queueAttempt(tx, { jobId, attemptNo: 1, resumeOf: null, requestKey: null, live: job.live });
  return { jobId, attemptId };
}

/**
 * The default speed when this run can be watched: the action has one and the edition's engine lists `live`.
 * Otherwise an asked-for live run is an ordinary run.
 */
async function liveSpeed(dataDir: string, edition: string, action: string): Promise<number | null> {
  if (!Object.hasOwn(LIVE_DEFAULT_SPEED, action)) return null;
  const engines = await readEngines(dataDir);
  if (!engines?.engines.some((e) => e.edition === edition && e.features.includes("live"))) return null;
  return LIVE_DEFAULT_SPEED[action as keyof typeof LIVE_DEFAULT_SPEED];
}

/**
 * The control file of an attempt that is not yet visible to the scheduler. A run whose file cannot be written stays
 * an ordinary run: the live preview never fails a run.
 */
async function makeLive(deps: Deps, attemptId: string, stepsPerSecond: number): Promise<void> {
  try {
    await writeLiveControl(deps.config.dataDir, attemptId, { paused: false, stepsPerSecond });
  } catch (e) {
    deps.log({ event: "internal_error", fingerprint: await fingerprint(String((e as Error).message)) });
  }
}

async function requireEngines(dataDir: string): Promise<void> {
  if (await readEngines(dataDir) === null) refuse("unavailable", "no engine has registered yet");
}

/** A recipe built before a reference check failed must not run on that engine either. */
async function refuseUnverified(tx: Tx, dataDir: string, edition: string): Promise<void> {
  const engine = (await readEngines(dataDir))?.engines.find((e) => e.edition === edition);
  if (engine === undefined) return;
  const [failed] = await tx`
    select 1 from app.verifications where engine_digest = ${engine.digest} and status = 'fail' limit 1`;
  if (failed !== undefined) refuse("unsupported", "this engine build failed a reference check");
}

/** Logs a refused queue insert; the transaction has already rolled back. */
export function logRefusal(deps: Deps, c: Ctx, edition: string, action: string, e: unknown): void {
  if (e instanceof Refusal && e.error.code === "queue_full") {
    // Every queue refusal is made by `full`, which names its limit.
    const limit = e.error.issues![0].code;
    deps.log({ event: "submit_refused", edition, action, limit, trace_id: c.get("traceId") });
  }
}

async function submit(deps: Deps, c: Ctx) {
  const { sql, config, log } = deps;
  const projectId = uuidParam(c, "pid");
  const key = idempotencyKey(c);
  const { recipeId, live } = await jsonBody<SubmitJobRequest>(c, "submit-job");
  if (!isUuid(recipeId)) refuse("not_found", "recipe not found");
  await requireEngines(config.dataDir);
  const requestSha256 = await sha256Hex(JSON.stringify([projectId, recipeId]));
  const about = { edition: "", action: "" };

  const work = sql.begin(async (tx) => {
    await lockQueue(tx);
    const [recipe] = await tx<
      { archived_at: Date | null; edition: Edition; action: string; output: number }[]
    >`select p.archived_at, p.edition, r.action, (r.estimate->>'outputBytes')::bigint as output
        from app.projects p join app.recipe_revisions r on r.project_id = p.id
       where p.id = ${projectId} and r.id = ${recipeId} and p.deleted_at is null for share of p`;
    if (recipe === undefined) refuse("not_found", "recipe not found");
    const [before] = await tx<{ id: string; request_sha256: string }[]>`
      select id, request_sha256 from app.jobs where idempotency_key = ${key}`;
    if (before !== undefined) {
      if (before.request_sha256 !== requestSha256) refuse("conflict", "the key was used for another request");
      return { response: { jobId: before.id, attempt: await latestSnapshot(tx, before.id) }, created: false };
    }
    if (recipe.archived_at !== null) refuse("conflict", "the project is archived");
    about.edition = recipe.edition;
    about.action = recipe.action;
    await refuseUnverified(tx, config.dataDir, recipe.edition);
    await checkQueue(tx, config.dataDir, [recipe.output]);
    const speed = live === true ? await liveSpeed(config.dataDir, recipe.edition, recipe.action) : null;
    const { jobId, attemptId } = await submitJob(tx, { projectId, recipeId, key, requestSha256, live: speed !== null });
    // Before the commit: the scheduler must never see the job without its control file.
    if (speed !== null) await makeLive(deps, attemptId, speed);
    return { response: { jobId, attempt: await readSnapshot(tx, attemptId) }, created: true };
  }) as Promise<{ response: JobResponse; created: boolean }>;

  let result: { response: JobResponse; created: boolean };
  try {
    result = await work;
  } catch (e) {
    logRefusal(deps, c, about.edition, about.action, e);
    throw e;
  }
  await withWaiting(deps, [result.response.attempt]);
  if (result.created) {
    log({ event: "job_submitted", ...about, job_id: result.response.jobId, trace_id: c.get("traceId") });
  }
  return c.json(result.response, 202);
}

/** Retry and resume: a new attempt of the same job. */
async function again(deps: Deps, c: Ctx, kind: "retry" | "resume") {
  const { sql, config } = deps;
  const sourceId = uuidParam(c, "aid");
  const key = idempotencyKey(c);
  const { live } = await optionalBody<RerunRequest>(c, "rerun");
  await requireEngines(config.dataDir);
  const about = { edition: "", action: "" };

  const work = sql.begin(async (tx) => {
    await lockQueue(tx);
    const [source] = await tx<
      { archived_at: Date | null; edition: Edition; action: string; output: number; job_id: string; attempt_no: number }[]
    >`select p.archived_at, p.edition, r.action, (r.estimate->>'outputBytes')::bigint as output, a.job_id, a.attempt_no
        from app.projects p join app.jobs j on j.project_id = p.id join app.attempts a on a.job_id = j.id
        join app.recipe_revisions r on r.id = j.recipe_id
       where a.id = ${sourceId} and p.deleted_at is null for share of p`;
    if (source === undefined) refuse("not_found", "attempt not found");
    const [used] = await tx<{ id: string; job_id: string; attempt_no: number; resume_of: string | null }[]>`
      select id, job_id, attempt_no, resume_of from app.attempts where request_key = ${key}`;
    if (used !== undefined) {
      const same = used.job_id === source.job_id && used.attempt_no === source.attempt_no + 1 &&
        used.resume_of === (kind === "resume" ? sourceId : null);
      if (!same) refuse("conflict", "the key was used for another request");
      return { jobId: used.job_id, attempt: await readSnapshot(tx, used.id) };
    }
    if (source.archived_at !== null) refuse("conflict", "the project is archived");
    const [latest] = await tx<{ job_id: string; state: AttemptState; attempt_no: number }[]>`
      select a.job_id, a.state, a.attempt_no from app.attempts a
       where a.id = ${sourceId} and a.attempt_no = (select max(m.attempt_no) from app.attempts m where m.job_id = a.job_id) for update`;
    if (latest === undefined) refuse("conflict", "only the latest attempt of a job can be repeated");
    if (kind === "retry") {
      if (!isTerminal(latest.state) || latest.state === "succeeded") refuse("conflict", "this attempt cannot be retried");
    } else {
      const [checkpoint] = await tx`
        select 1 from app.artifacts where attempt_id = ${sourceId} and name = 'checkpoint.bin'`;
      if (source.edition !== "materials" || latest.state !== "cancelled" || checkpoint === undefined) {
        refuse("unsupported", "only a cancelled materials run with a checkpoint can be resumed");
      }
    }
    about.edition = source.edition;
    about.action = source.action;
    await refuseUnverified(tx, config.dataDir, source.edition);
    await checkQueue(tx, config.dataDir, [source.output]);
    const speed = live === true ? await liveSpeed(config.dataDir, source.edition, source.action) : null;
    const id = await queueAttempt(tx, {
      jobId: latest.job_id,
      attemptNo: latest.attempt_no + 1,
      resumeOf: kind === "resume" ? sourceId : null,
      requestKey: key,
      live: speed !== null,
    });
    if (speed !== null) await makeLive(deps, id, speed);
    return { jobId: latest.job_id, attempt: await readSnapshot(tx, id) };
  }) as Promise<JobResponse>;

  let response: JobResponse;
  try {
    response = await work;
  } catch (e) {
    logRefusal(deps, c, about.edition, about.action, e);
    throw e;
  }
  await withWaiting(deps, [response.attempt]);
  return c.json(response, 202);
}

export const jobs: Mount = (app, deps) => {
  const { sql } = deps;
  app.post(`${API_PREFIX}/projects/:pid/jobs`, (c) => submit(deps, c));
  app.post(`${API_PREFIX}/attempts/:aid/retry`, (c) => again(deps, c, "retry"));
  app.post(`${API_PREFIX}/attempts/:aid/resume`, (c) => again(deps, c, "resume"));

  app.get(`${API_PREFIX}/jobs`, async (c) => {
    const { state, edition, projectId, studyId, cursor } = c.req.query();
    for (const id of [projectId, studyId]) {
      if (id !== undefined && !isUuid(id)) refuse("validation", "expected an id");
    }
    const after = cursor === undefined ? null : decodeCursor(cursor);
    const limit = 50;
    // One row per job: its latest attempt carries the job's state.
    const rows = await sql<SnapshotRow[]>`
      ${select(sql)}
        and a.attempt_no = (select max(m.attempt_no) from app.attempts m where m.job_id = a.job_id)
        ${state === undefined ? sql`` : sql`and a.state = ${state}`}
        ${edition === undefined ? sql`` : sql`and p.edition = ${edition}`}
        ${projectId === undefined ? sql`` : sql`and j.project_id = ${projectId}`}
        ${studyId === undefined ? sql`` : sql`and j.study_id = ${studyId}`}
        ${after === null ? sql`` : sql`and (j.created_at, j.id) < (${after.at}::text::timestamptz, ${after.id}::uuid)`}
      order by j.created_at desc, j.id desc limit ${limit + 1}`;
    const page = rows.slice(0, limit);
    const last = page[page.length - 1];
    const items = page.map((r) => ({ jobId: r.job_id, attempt: snapshot(r) }));
    await withWaiting(deps, items.map((i) => i.attempt));
    return c.json(
      {
        items,
        nextCursor: rows.length > limit ? encodeCursor(last.cursor_at, last.job_id) : null,
      } satisfies JobListResponse,
    );
  });

  app.get(`${API_PREFIX}/attempts/:aid`, async (c) => {
    const attempt = await readSnapshot(sql, uuidParam(c, "aid"));
    await withWaiting(deps, [attempt]);
    return c.json(attempt);
  });

  app.post(`${API_PREFIX}/attempts/:aid/cancel`, async (c) => {
    const id = uuidParam(c, "aid");
    const attempt = await sql.begin(async (tx) => {
      const [project] = await tx`
        select p.id from app.projects p join app.jobs j on j.project_id = p.id join app.attempts a on a.job_id = j.id
         where a.id = ${id} and p.deleted_at is null for share of p`;
      if (project === undefined) refuse("not_found", "attempt not found");
      const cancelled = await cancelAttempt(tx, id);
      if (!cancelled.ok) throw new Refusal(cancelled.error);
      return await readSnapshot(tx, id);
    });
    return c.json(attempt as AttemptSnapshot, 202);
  });
};
