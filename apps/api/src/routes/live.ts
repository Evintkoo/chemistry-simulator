// The live preview of one attempt: the newest frame the scheduler copied out, and the viewer's control.
import { API_PREFIX, type AttemptState, type LiveControl } from "@bstudio/contracts";
import { isTerminal } from "@bstudio/domain-core/attempt";
import {
  liveDir,
  liveFramePath,
  liveFrameSeq,
  liveWatchedPath,
  makeStoreDir,
  refuse,
  writeLiveControl,
} from "@bstudio/server-kit";
import { type Deps, type Mount, uuidParam } from "../app.ts";
import { jsonBody } from "../body.ts";

export const MAX_STREAMS = 4;
export const HEARTBEAT_MS = 2000;
const FRAME_POLL_MS = 30;
const STATE_POLL_MS = 500;
const WATCHED_EVERY_MS = 1000;

/** A u32 length (little endian) and that many bytes of one frame; no bytes is the heartbeat. */
export function message(frame: Uint8Array): Uint8Array {
  const out = new Uint8Array(4 + frame.length);
  new DataView(out.buffer).setUint32(0, frame.length, true);
  out.set(frame, 4);
  return out;
}

export const live: Mount = (app, deps: Deps) => {
  const { sql, config } = deps;
  const heartbeatMs = deps.liveHeartbeatMs ?? HEARTBEAT_MS;
  let streams = 0;

  /** No row once the project is in the bin. */
  const stateOf = async (id: string): Promise<AttemptState> => {
    const [row] = await sql<{ state: AttemptState }[]>`
      select a.state from app.attempts a join app.jobs j on j.id = a.job_id join app.projects p on p.id = j.project_id
       where a.id = ${id} and p.deleted_at is null`;
    if (row === undefined) refuse("not_found", "attempt not found");
    return row.state;
  };

  /** An open stream is a viewer: the scheduler paces a run only while this file is fresh. */
  const watching = async (id: string): Promise<void> => {
    const path = liveWatchedPath(config.dataDir, id);
    try {
      await makeStoreDir(liveDir(config.dataDir));
      await Deno.writeFile(path, new Uint8Array(0), { mode: 0o640 });
      const now = new Date();
      await Deno.utime(path, now, now);
    } catch {
      // the run then goes on at full speed
    }
  };

  const readFrame = async (id: string): Promise<{ seq: number; bytes: Uint8Array } | null> => {
    try {
      const bytes = await Deno.readFile(liveFramePath(config.dataDir, id));
      const seq = liveFrameSeq(bytes);
      return seq === null ? null : { seq, bytes };
    } catch (e) {
      if (e instanceof Deno.errors.NotFound) return null;
      throw e;
    }
  };

  app.get(`${API_PREFIX}/attempts/:aid/live`, async (c) => {
    const id = uuidParam(c, "aid");
    let state = await stateOf(id);
    if (streams >= MAX_STREAMS) refuse("queue_full", "too many live views are open; close one and try again");
    streams++;
    let stopped = false;
    const release = () => {
      if (stopped) return;
      stopped = true;
      streams--;
    };
    let seq: number | null = null;
    let sentAt = performance.now();
    let stateAt = sentAt;
    let watchedAt = -Infinity;

    // One message per pull: nothing is read ahead, so a slow viewer skips frames and never lags.
    const next = async (): Promise<Uint8Array | null> => {
      while (!stopped && !deps.shutdown?.aborted) {
        const now = performance.now();
        const ended = isTerminal(state);
        if (!ended && now - watchedAt >= WATCHED_EVERY_MS) {
          watchedAt = now;
          await watching(id);
        }
        const frame = await readFrame(id);
        if (frame !== null && frame.seq !== seq) {
          seq = frame.seq;
          sentAt = now;
          return message(frame.bytes);
        }
        // The last frame has gone out: a final run has nothing more.
        if (ended) return null;
        if (now - sentAt >= heartbeatMs) {
          sentAt = now;
          return message(new Uint8Array(0));
        }
        await new Promise((done) => setTimeout(done, FRAME_POLL_MS));
        if (performance.now() - stateAt >= STATE_POLL_MS) {
          stateAt = performance.now();
          state = await stateOf(id).catch(() => "cancelled" as const); // hidden meanwhile
        }
      }
      return null;
    };

    const body = new ReadableStream<Uint8Array>({
      async pull(controller) {
        try {
          const bytes = await next();
          if (stopped) return;
          if (bytes === null) {
            release();
            controller.close();
          } else controller.enqueue(bytes);
        } catch (e) {
          release();
          throw e;
        }
      },
      cancel: release,
    }, { highWaterMark: 0 });
    return new Response(body, { headers: { "content-type": "application/octet-stream" } });
  });

  app.put(`${API_PREFIX}/attempts/:aid/live-control`, async (c) => {
    const id = uuidParam(c, "aid");
    const control = await jsonBody<LiveControl>(c, "live-control");
    if (isTerminal(await stateOf(id))) refuse("conflict", "the run has ended");
    await writeLiveControl(config.dataDir, id, control);
    return new Response(null, { status: 204 });
  });
};
