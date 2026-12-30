// The scheduler's half of the live preview (spec L3): copy the worker's frames out, pass the viewer's control in.
// Nothing here may fail a run: every error is dropped, and the next round tries again.
import { constants, open } from "node:fs/promises";
import { LIVE_MAX_FRAME_BYTES, type LiveControl } from "@bstudio/contracts";
import {
  controlText,
  liveControlPath,
  liveDir,
  liveFramePath,
  liveStatePath,
  liveFrameInfo,
  liveWatchedPath,
  makeStoreDir,
  parseControl,
  replaceFile,
  type Sql,
} from "@bstudio/server-kit";

export const UNWATCHED_MS = 10_000;
/** The same, while another run waits for the slot. */
export const UNWATCHED_WAITING_MS = 2_000;
export const PAUSE_LIMIT_MS = 10 * 60_000;
/** A paced run whose step stood still this long counts toward its wall limit again. */
export const STALLED_MS = 10_000;
/** The absolute limit of a live run. */
export const LIVE_MAX_MS = 12 * 60 * 60_000;
const TICK_MS = 30;
const FULL_SPEED: LiveControl = { paused: false, stepsPerSecond: 0 };

/**
 * What the worker is told: the viewer's wish, or full speed when nobody has watched for 10 s (2 s while a run is
 * waiting) or the run has been paused for 10 minutes. Times are epoch milliseconds; `changedAt` is when the wish was
 * last written.
 */
export function effectiveControl(
  wish: LiveControl | null,
  at: { now: number; watchedAt: number; changedAt: number; waiting?: boolean },
): LiveControl {
  const unwatchedMs = at.waiting ? UNWATCHED_WAITING_MS : UNWATCHED_MS;
  if (wish === null || at.now - at.watchedAt >= unwatchedMs) return FULL_SPEED;
  if (wish.paused && at.now - at.changedAt >= PAUSE_LIMIT_MS) return FULL_SPEED;
  return wish;
}

/** Whether the wall limit stops counting: paused, or paced while the frames still advance. */
export function holdsClock(control: LiveControl, advancedAt: number, now: number): boolean {
  return control.paused || (control.stepsPerSecond > 0 && now - advancedAt < STALLED_MS);
}

/**
 * The frame the worker last published, or null. The path is the worker's to change at any moment, so the file is
 * opened without following a link and without blocking on a pipe, and the open handle is what gets checked: a
 * regular file of the worker's own uid, no larger than a frame may be.
 */
export async function readFrame(path: string, uid: number): Promise<Uint8Array | null> {
  let file;
  try {
    file = await open(path, constants.O_RDONLY | constants.O_NOFOLLOW | constants.O_NONBLOCK);
  } catch {
    return null; // not written yet, or a link
  }
  try {
    const info = await file.stat();
    if (!info.isFile() || info.uid !== uid || info.size > LIVE_MAX_FRAME_BYTES) return null;
    const buffer = new Uint8Array(info.size);
    let size = 0;
    while (size < buffer.length) {
      const { bytesRead } = await file.read(buffer, size, buffer.length - size, size);
      if (bytesRead === 0) break;
      size += bytesRead;
    }
    return buffer.subarray(0, size);
  } finally {
    await file.close();
  }
}

export type LiveRun = {
  readonly dataDir: string;
  readonly attemptId: string;
  readonly uid: number;
  /** `<attempt>/live`, the worker's; `<attempt>/in`, read-only for it. */
  readonly liveDir: string;
  readonly inDir: string;
  /** Whether another run is queued, as last seen. */
  readonly waiting?: () => boolean;
};

export type Live = {
  /** True while the run is paused, or paced and going on, so the wall limit must not count (`holdsClock`). */
  held(): boolean;
  /** Stops and copies the last frame; call once the worker is gone. */
  stop(): Promise<void>;
};

/** Writes the first control file before the worker starts, then follows both files until `stop`. */
export async function startLive(run: LiveRun): Promise<Live> {
  const started = Date.now();
  let told = "";
  let inForce = FULL_SPEED;
  let step = -1;
  let advancedAt = -Infinity;
  let seq: number | null = null;
  let stopped = false;

  const control = async () => {
    const path = liveControlPath(run.dataDir, run.attemptId);
    const changedAt = (await Deno.stat(path)).mtime?.getTime() ?? 0;
    const wish = parseControl(await Deno.readTextFile(path));
    const watched = await Deno.stat(liveWatchedPath(run.dataDir, run.attemptId)).then(
      (info) => info.mtime?.getTime() ?? 0,
      () => 0,
    );
    // A run starts with its grace: a viewer has that long to arrive.
    const at = { now: Date.now(), watchedAt: Math.max(started, watched), changedAt, waiting: run.waiting?.() };
    const next = effectiveControl(wish, at);
    inForce = next;
    const text = controlText(next);
    if (text === told) return;
    await replaceFile(`${run.inDir}/live.json`, text, 0o444);
    // What holds now, for the viewers: a rule may have overruled the wish.
    await makeStoreDir(liveDir(run.dataDir));
    await replaceFile(liveStatePath(run.dataDir, run.attemptId), text, 0o640);
    told = text;
  };
  const frame = async () => {
    const bytes = await readFrame(`${run.liveDir}/frame.bin`, run.uid);
    if (bytes === null) return;
    const next = liveFrameInfo(bytes);
    if (next === null || next.seq === seq) return;
    await makeStoreDir(liveDir(run.dataDir));
    await replaceFile(liveFramePath(run.dataDir, run.attemptId), bytes, 0o640);
    seq = next.seq;
    if (next.step > step) {
      step = next.step;
      advancedAt = Date.now();
    }
  };
  const round = async () => {
    await control().catch(() => {});
    await frame().catch(() => {});
  };

  await round();
  const loop = (async () => {
    while (!stopped) {
      await new Promise((done) => setTimeout(done, TICK_MS));
      await round();
    }
  })();
  return {
    held: () => holdsClock(inForce, advancedAt, Date.now()),
    async stop() {
      stopped = true;
      await loop;
      await frame().catch(() => {});
    },
  };
}

/** What `runWorker` gets for a live run, and for an ordinary one (`live` null). */
export function liveLimits(live: Live | null, maxMs = LIVE_MAX_MS) {
  return { held: live?.held, maxMs: live === null ? undefined : maxMs };
}

/**
 * Removes the live files nothing will use: those of attempts that ended more than 5 s ago (an open stream may still
 * be reading the last frame before that), and, after a minute, those whose attempt never appeared. A queued run keeps
 * its control file. Run again and again: a stream can write its `watched` file just after a run was recovered.
 */
export async function cleanLive(sql: Sql, dataDir: string, now = new Date()): Promise<void> {
  const files = new Map<string, number>(); // attempt id -> newest change
  const names: string[] = [];
  try {
    for await (const entry of Deno.readDir(liveDir(dataDir))) {
      names.push(entry.name);
      const id = entry.name.split(".")[0];
      const info = await Deno.stat(`${liveDir(dataDir)}/${entry.name}`).catch(() => null);
      files.set(id, Math.max(files.get(id) ?? 0, info?.mtime?.getTime() ?? 0));
    }
  } catch (e) {
    if (e instanceof Deno.errors.NotFound) return;
    throw e;
  }
  const rows = await sql<{ id: string; ended: boolean }[]>`
    select id::text, state not in ('queued','starting','running','cancelling','finalizing')
           and coalesce(finished_at < clock_timestamp() - interval '5 seconds', true) as ended
      from app.attempts where id::text = any(${[...files.keys()]}::text[])`;
  const ended = new Map(rows.map((r) => [r.id, r.ended]));
  // By name, so that a temporary file left by a killed process goes too.
  for (const name of names) {
    const id = name.split(".")[0];
    if (!(ended.get(id) ?? now.getTime() - files.get(id)! > 60_000)) continue;
    await Deno.remove(`${liveDir(dataDir)}/${name}`).catch((e) => {
      if (!(e instanceof Deno.errors.NotFound)) throw e;
    });
  }
}
