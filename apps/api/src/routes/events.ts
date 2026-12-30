import { API_PREFIX, type AttemptState } from "@bstudio/contracts";
import { isTerminal } from "@bstudio/domain-core/attempt";
import { refuse } from "@bstudio/server-kit";
import { type Deps, type Mount, uuidParam } from "../app.ts";

const PAGE = 500;

export function planReplay(after: number, seq: number): "resync" | "replay" {
  return after > seq ? "resync" : "replay";
}

type EventRow = { seq: number; kind: string; at: Date; body: Record<string, unknown> };

const frame = (seq: number, kind: string, data: unknown) =>
  `id: ${seq}\nevent: ${kind}\ndata: ${JSON.stringify(data)}\n\n`;

export const events: Mount = (app, deps: Deps) => {
  const { sql, log } = deps;
  const pollMs = deps.ssePollMs ?? 500;
  const heartbeatMs = deps.sseHeartbeatMs ?? 15000;

  app.get(`${API_PREFIX}/attempts/:aid/events`, async (c) => {
    const id = uuidParam(c, "aid");
    const text = c.req.header("Last-Event-ID") ?? c.req.query("after") ?? "0";
    if (!/^\d{1,15}$/.test(text)) refuse("validation", "the event cursor must be a number");
    const after = Number(text);
    const traceId = c.get("traceId");

    // State and seq from one statement; no row once the project is in the bin.
    const read = async () =>
      (await sql<{ state: AttemptState; seq: number }[]>`
        select a.state, a.seq from app.attempts a join app.jobs j on j.id = a.job_id join app.projects p on p.id = j.project_id
         where a.id = ${id} and p.deleted_at is null`)[0];
    const first = await read();
    if (first === undefined) refuse("not_found", "attempt not found");

    let stopped = false;
    let wake = () => {};
    const stop = () => {
      stopped = true;
      wake();
    };
    const sleep = (ms: number) =>
      new Promise<void>((resolve) => {
        const timer = setTimeout(resolve, ms);
        wake = () => {
          clearTimeout(timer);
          resolve();
        };
      });

    const row = (e: EventRow) => {
      const { live: _live, ...body } = e.body; // for the attempt snapshot, not part of the stream
      return frame(e.seq, e.kind, { type: e.kind, ...body, seq: e.seq, attemptId: id, at: e.at.toISOString() });
    };
    const page = (from: number) =>
      sql<EventRow[]>`select seq, kind, at, body from app.events where attempt_id = ${id} and seq > ${from} order by seq limit ${PAGE}`;

    async function* frames(): AsyncGenerator<string, void> {
      let reason = "client";
      log({ event: "sse_open", replayed: Math.max(0, first.seq - after), attempt_id: id, trace_id: traceId });
      try {
        // A finished attempt the client has fully seen: repeat its last event and close.
        if (isTerminal(first.state) && after >= first.seq) {
          const [last] = await sql<EventRow[]>`
            select seq, kind, at, body from app.events where attempt_id = ${id} and kind = 'terminal'`;
          if (last !== undefined) yield row(last);
          reason = "terminal";
          return;
        }
        if (planReplay(after, first.seq) === "resync") {
          reason = "resync";
          yield frame(first.seq, "resync", {
            type: "resync",
            seq: first.seq,
            attemptId: id,
            at: new Date().toISOString(),
          });
          return;
        }
        let cursor = after;
        let quiet = performance.now();
        while (!stopped && !deps.shutdown?.aborted) {
          const rows = await page(cursor);
          for (const e of rows) {
            cursor = e.seq;
            yield row(e);
            if (e.kind === "terminal") {
              reason = "terminal";
              return;
            }
          }
          if (rows.length > 0) quiet = performance.now();
          if (rows.length === PAGE) continue;
          if (await read() === undefined) {
            reason = "hidden";
            return;
          }
          if (performance.now() - quiet >= heartbeatMs) {
            quiet = performance.now();
            yield ": hb\n\n";
          }
          await sleep(Math.min(pollMs, heartbeatMs));
        }
      } catch (e) {
        reason = "error";
        throw e;
      } finally {
        log({ event: "sse_close", reason, attempt_id: id, trace_id: traceId });
      }
    }

    deps.shutdown?.addEventListener("abort", stop, { once: true });
    const source = frames();
    const encoder = new TextEncoder();
    const release = () => deps.shutdown?.removeEventListener("abort", stop);
    let pulling: Promise<unknown> = Promise.resolve();
    const body = new ReadableStream<Uint8Array>({
      async pull(controller) {
        const next = source.next();
        pulling = next;
        const { value, done } = await next;
        if (stopped && !deps.shutdown?.aborted) return;
        if (done) {
          release();
          controller.close();
        } else controller.enqueue(encoder.encode(value));
      },
      async cancel() {
        stop();
        release();
        await pulling.catch(() => {});
        await source.return();
      },
    });
    return new Response(body, { headers: { "content-type": "text/event-stream" } });
  });
};
