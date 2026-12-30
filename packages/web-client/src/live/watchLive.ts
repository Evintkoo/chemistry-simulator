import { LIVE_END, LIVE_MAX_FRAME_BYTES, type LiveControlState } from "@bstudio/contracts";
import { decodeLive, type LiveFrame } from "./decodeLive.ts";

/**
 * connecting -> waiting (connected, no frame yet: queued) -> live.
 * reconnecting after a broken, silent or closed stream; ended at the server's end message (run final);
 * failed when the server refuses the request.
 */
export type LiveState = "connecting" | "waiting" | "live" | "reconnecting" | "ended" | "failed";

export type WatchLiveOptions = {
  /** Origin of the API. Empty in the app. */
  readonly baseUrl?: string;
  readonly fetchImpl?: typeof fetch;
  /** The server sends a heartbeat every 2 s; this much silence means a dead stream. */
  readonly silenceMs?: number;
  /** First wait before a reconnect; doubles up to 5 s. */
  readonly retryMs?: number;
  /** The pause and speed in force, and whether the run has a live picture at all. */
  readonly onControl?: (control: LiveControlState) => void;
};

const MAX_RETRY_MS = 5000;

export function liveUrl(attemptId: string, baseUrl = ""): string {
  return `${baseUrl}/api/v1/attempts/${encodeURIComponent(attemptId)}/live`;
}

export type LiveChunk = {
  /** Messages completed by this chunk, heartbeats included. */
  messages: number;
  /** The newest frame among them. */
  frame: Uint8Array | null;
  controls: LiveControlState[];
  ended: boolean;
};

const OPENING_BRACE = 123;

/** Splits the stream into messages: heartbeats, control states, frames and the end of the run. */
export function createLiveReader(): (chunk: Uint8Array) => LiveChunk {
  let buffer = new Uint8Array(64 * 1024);
  let used = 0;
  return (chunk) => {
    if (used + chunk.length > buffer.length) {
      const bigger = new Uint8Array(Math.max(buffer.length * 2, used + chunk.length));
      bigger.set(buffer.subarray(0, used));
      buffer = bigger;
    }
    buffer.set(chunk, used);
    used += chunk.length;
    const view = new DataView(buffer.buffer);
    let at = 0;
    let start = -1;
    let end = -1;
    const got: LiveChunk = { messages: 0, frame: null, controls: [], ended: false };
    while (used - at >= 4) {
      const length = view.getUint32(at, true);
      if (length === LIVE_END) {
        got.messages += 1;
        got.ended = true;
        at += 4;
        continue;
      }
      if (length > LIVE_MAX_FRAME_BYTES) throw new Error("live message too long");
      if (used - at - 4 < length) break;
      got.messages += 1;
      if (length > 0 && buffer[at + 4] === OPENING_BRACE) {
        got.controls.push(JSON.parse(new TextDecoder().decode(buffer.subarray(at + 4, at + 4 + length))) as LiveControlState);
      } else if (length > 0) {
        start = at + 4;
        end = start + length;
      }
      at += 4 + length;
    }
    // Only the newest frame is kept: a slow reader skips, it never lags.
    got.frame = start < 0 ? null : buffer.slice(start, end);
    buffer.copyWithin(0, at, used);
    used -= at;
    return got;
  };
}

export function watchLive(
  attemptId: string,
  onFrame: (frame: LiveFrame) => void,
  onState: (state: LiveState) => void,
  options: WatchLiveOptions = {},
): { close(): void } {
  const { baseUrl = "", silenceMs = 10_000, retryMs = 500 } = options;
  const fetchImpl = options.fetchImpl ?? ((input: RequestInfo | URL, init?: RequestInit) => fetch(input, init));
  let closed = false;
  let state: LiveState | null = null;
  let controller = new AbortController();
  let timer: ReturnType<typeof setTimeout> | undefined;
  let wait = retryMs;
  // Kept across reconnects, so that the frame a new stream starts with is not delivered twice.
  let seq: number | null = null;

  const report = (next: LiveState) => {
    if (closed || next === state) return;
    state = next;
    onState(next);
  };
  const watchdog = () => {
    clearTimeout(timer);
    timer = setTimeout(() => controller.abort(), silenceMs);
  };
  const retry = () => {
    clearTimeout(timer);
    if (closed) return;
    report("reconnecting");
    timer = setTimeout(() => void connect(), wait);
    wait = Math.min(wait * 2, MAX_RETRY_MS);
  };

  async function connect(): Promise<void> {
    controller = new AbortController();
    watchdog();
    try {
      const response = await fetchImpl(liveUrl(attemptId, baseUrl), { signal: controller.signal });
      if (!response.ok || response.body === null) {
        // Too many streams or a server that is not ready: try again. Anything else will not change.
        if (response.status === 429 || response.status >= 500) return retry();
        clearTimeout(timer);
        report("failed");
        return;
      }
      const reader = response.body.getReader();
      const read = createLiveReader();
      for (;;) {
        const { done, value } = await reader.read();
        if (closed) return;
        // Closed without the end message: the connection is lost, the run is not over.
        if (done) return retry();
        watchdog();
        const { messages, frame, controls, ended } = read(value);
        if (messages === 0) continue;
        wait = retryMs;
        for (const control of controls) options.onControl?.(control);
        const decoded = frame === null ? null : decodeLive(frame);
        // A frame that cannot be read is skipped; the next one replaces it anyway.
        if (decoded?.ok) {
          report("live");
          if (decoded.value.header.seq !== seq) {
            seq = decoded.value.header.seq;
            onFrame(decoded.value);
          }
        } else if (state !== "live") {
          report("waiting");
        }
        if (ended) {
          clearTimeout(timer);
          report("ended");
          return;
        }
      }
    } catch {
      retry();
    }
  }

  report("connecting");
  void connect();
  return {
    close(): void {
      closed = true;
      clearTimeout(timer);
      controller.abort();
    },
  };
}
