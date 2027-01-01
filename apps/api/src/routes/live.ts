// The live preview of one attempt: the newest frame the scheduler copied out, and the viewer's control.
import {
  API_PREFIX,
  type AttemptState,
  LIVE_END,
  type LiveControl,
  type LiveControlState,
} from "@bstudio/contracts";
import { isTerminal } from "@bstudio/domain-core/attempt";
import {
  liveControlPath,
  liveDir,
  liveFramePath,
  liveFrameSeq,
  liveStatePath,
  liveWatchedPath,
  makeStoreDir,
  parseControl,
  Refusal,
  refuse,
  writeLiveControl,
} from "@bstudio/server-kit";
import { type Deps, type Mount, uuidParam } from "../app.ts";
import { jsonBody } from "../body.ts";

export const MAX_STREAMS = 4;
export const HEARTBEAT_MS = 2000;
const FRAME_POLL_MS = 30;
const STATE_POLL_MS = 500;
const WATCHED_EVERY_MS = 500; // well inside the 2 s the scheduler allows while a run waits
const CONTROL_POLL_MS = 100;

/** A u32 length (little endian) and that many bytes of one frame; no bytes is the heartbeat. */
export function message(frame: Uint8Array): Uint8Array {
  const out = new Uint8Array(4 + frame.length);
  new DataView(out.buffer).setUint32(0, frame.length, true);
  out.set(frame, 4);
  return out;
}

/** The message that says the run is final and everything has been sent. */
const END = (() => {
  const out = new Uint8Array(4);
  new DataView(out.buffer).setUint32(0, LIVE_END, true);
  return out;
})();

const NOT_LIVE: LiveControlState = { live: false, paused: false, stepsPerSecond: 0 };

/**
 * What holds now. The scheduler publishes it for every live run it supervises; before that, the wish of a run
 * submitted live is all there is.
 */
export async function controlState(dataDir: string, id: string, state: AttemptState): Promise<LiveControlState> {
  if (isTerminal(state)) return NOT_LIVE;
  const read = (path: string) => Deno.readTextFile(path).then(parseControl, () => null);
  const inForce = await read(liveStatePath(dataDir, id));
  const control = inForce ??
    (state === "queued" || state === "starting" ? await read(liveControlPath(dataDir, id)) : null);
  return control === null ? NOT_LIVE : { live: true, ...control };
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
    // Gives the place back once, however often the stream is ended.
    const release = () => {
      streams -= Number(!stopped);
      stopped = true;
    };
    let seq: number | null = null;
    let told = "";
    let sentAt = performance.now();
    let stateAt = sentAt;
    let toldAt = -Infinity;
    let watchedAt = -Infinity;
    let done = false;

    // One message per pull: nothing is read ahead, so a slow viewer skips frames and never lags.
    const next = async (): Promise<Uint8Array | null> => {
      while (!stopped && !done) {
        const now = performance.now();
        const ended = isTerminal(state);
        if (!ended && now - watchedAt >= WATCHED_EVERY_MS) {
          watchedAt = now;
          await watching(id);
        }
        if (now - toldAt >= CONTROL_POLL_MS) {
          toldAt = now;
          const control = JSON.stringify(await controlState(config.dataDir, id, state));
          if (control !== told) {
            told = control;
            sentAt = now;
            return message(new TextEncoder().encode(control));
          }
        }
        const frame = await readFrame(id);
        if (frame !== null && frame.seq !== seq) {
          seq = frame.seq;
          sentAt = now;
          return message(frame.bytes);
        }
        // The last frame has gone out: a final run has only its end left to say.
        if (ended) {
          done = true;
          return END;
        }
        if (now - sentAt >= heartbeatMs) {
          sentAt = now;
          return message(new Uint8Array(0));
        }
        await new Promise((r) => setTimeout(r, FRAME_POLL_MS));
        if (performance.now() - stateAt >= STATE_POLL_MS) {
          stateAt = performance.now();
          try {
            state = await stateOf(id);
          } catch (e) {
            if (e instanceof Refusal) throw e; // the project went to the bin: not an end either
            // the database did not answer; try again
          }
        }
      }
      return null;
    };

    // A stream that stops before the end message must look lost, not finished: it is broken, never closed.
    // Set by `start`, which runs while the stream is made.
    let abort!: () => void;
    const body = new ReadableStream<Uint8Array>({
      start(controller) {
        abort = () => {
          release();
          controller.error(new Error("the server is stopping"));
        };
        deps.shutdown?.addEventListener("abort", abort, { once: true });
      },
      async pull(controller) {
        try {
          const bytes = await next();
          if (stopped) return;
          if (bytes === null) {
            release();
            deps.shutdown?.removeEventListener("abort", abort);
            controller.close();
          } else controller.enqueue(bytes);
        } catch (e) {
          release();
          deps.shutdown?.removeEventListener("abort", abort);
          controller.error(e);
        }
      },
      cancel() {
        release();
        deps.shutdown?.removeEventListener("abort", abort);
      },
    }, { highWaterMark: 0 });
    return new Response(body, { headers: { "content-type": "application/octet-stream" } });
  });

  app.get(`${API_PREFIX}/attempts/:aid/live-control`, async (c) => {
    const id = uuidParam(c, "aid");
    return c.json(await controlState(config.dataDir, id, await stateOf(id)));
  });

  app.put(`${API_PREFIX}/attempts/:aid/live-control`, async (c) => {
    const id = uuidParam(c, "aid");
    const control = await jsonBody<LiveControl>(c, "live-control");
    if (isTerminal(await stateOf(id))) refuse("conflict", "the run has ended");
    await writeLiveControl(config.dataDir, id, control);
    return new Response(null, { status: 204 });
  });
};
