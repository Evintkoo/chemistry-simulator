import type { AttemptSnapshot, StreamEvent } from "@bstudio/contracts";
import { type Connectivity, type ConnectivityEvent, reduceConnectivity } from "./connectivity.ts";
import { isTerminal, reconcileEvent, type ResyncReason } from "./reconcileEvent.ts";

export type MetricsSample =
  | { readonly seq: number; readonly step: number; readonly values: Readonly<Record<string, number>> }
  | { readonly seq: number; readonly gap: true };

export type StreamView = {
  readonly snapshot: AttemptSnapshot;
  readonly series: readonly MetricsSample[];
  readonly warnings: readonly string[];
  readonly connectivity: Connectivity;
};

export type TimerId = "silence" | "poll" | "retry";
export type StreamInput = { readonly at: number } & (
  | { readonly type: "start"; readonly hasEventSource: boolean }
  | { readonly type: "event"; readonly event: StreamEvent }
  | { readonly type: "timer"; readonly id: TimerId }
  | { readonly type: "snapshot"; readonly snapshot: AttemptSnapshot }
  | { readonly type: "snapshotFailed"; readonly rand: number }
  | { readonly type: "streamError" | "online" | "offline" | "close" }
);
export type StreamEffect =
  | { readonly type: "open"; readonly after: number }
  | { readonly type: "closeStream" }
  | { readonly type: "get"; readonly timeoutMs: number }
  | { readonly type: "timer"; readonly id: TimerId; readonly ms: number }
  | { readonly type: "clearTimers" };

export type StreamState = {
  /** Replayed from seq 0, because a snapshot has no series and no warnings. */
  readonly cursor: AttemptSnapshot;
  /** The last snapshot the server sent. */
  readonly fetched: AttemptSnapshot;
  readonly series: readonly MetricsSample[];
  readonly warnings: readonly string[];
  readonly connectivity: Connectivity;
  readonly hasEventSource: boolean;
  readonly streamErrors: number;
  readonly polling: boolean;
  readonly failedPolls: number;
  /** A reopen is pending: further resync results are dropped. */
  readonly reopening: boolean;
  /** The server asked for a resync: the next snapshot becomes the cursor. */
  readonly adoptNext: boolean;
  readonly resyncs: number;
  readonly resyncReason: ResyncReason | null;
  readonly done: boolean;
};

const SILENCE_MS = 15000;
const GET_MS = 5000;
const POLL_MS = 2000;
const RETRY_MS = 60000;
const MAX_STREAM_ERRORS = 3;

const silence: StreamEffect = { type: "timer", id: "silence", ms: SILENCE_MS };
const get: StreamEffect = { type: "get", timeoutMs: GET_MS };
const stop: readonly StreamEffect[] = [{ type: "closeStream" }, { type: "clearTimers" }];

type Step = { state: StreamState; effects: readonly StreamEffect[] };

export function initialStream(initial: AttemptSnapshot): StreamState {
  return {
    cursor: { ...initial, seq: 0, state: "queued", phase: null, progress: null, validity: null, errorCode: null },
    fetched: initial,
    series: [],
    warnings: [],
    connectivity: { status: "live", lastConfirmedAt: null },
    hasEventSource: true,
    streamErrors: 0,
    polling: false,
    failedPolls: 0,
    reopening: false,
    adoptNext: false,
    resyncs: 0,
    resyncReason: null,
    done: false,
  };
}

export function streamView(s: StreamState): StreamView {
  return {
    snapshot: s.cursor.seq > s.fetched.seq ? s.cursor : s.fetched,
    series: s.series,
    warnings: s.warnings,
    connectivity: s.connectivity,
  };
}

function connect(s: StreamState, e: ConnectivityEvent): StreamState {
  return { ...s, connectivity: reduceConnectivity(s.connectivity, e) };
}

function applyEvent(s: StreamState, event: StreamEvent, at: number): Step {
  const wasPolling = s.polling;
  const alive: StreamState = connect({ ...s, polling: false, streamErrors: 0, failedPolls: 0 }, { type: "confirmed", at });
  const rearm: readonly StreamEffect[] = wasPolling ? [{ type: "clearTimers" }, silence] : [silence];
  const result = reconcileEvent(alive.cursor, event);
  if (result.kind === "duplicate") return { state: alive, effects: rearm };
  if (result.kind === "resync") {
    if (alive.reopening) return { state: alive, effects: [] };
    const server = result.reason === "server";
    return {
      state: { ...alive, reopening: true, adoptNext: server, resyncs: alive.resyncs + 1, resyncReason: result.reason },
      effects: [{ type: "closeStream" }, server ? get : { type: "open", after: alive.cursor.seq }],
    };
  }
  const state: StreamState = {
    ...alive,
    cursor: result.snapshot,
    reopening: false,
    series: event.type === "metrics" ? [...alive.series, { seq: event.seq, step: event.step, values: event.values }] : alive.series,
    warnings: event.type === "warning" ? [...alive.warnings, event.code] : alive.warnings,
  };
  if (isTerminal(result.snapshot.state)) return { state: { ...state, done: true }, effects: stop };
  return { state, effects: rearm };
}

function applySnapshot(s: StreamState, snapshot: AttemptSnapshot, at: number): Step {
  const state = connect({ ...s, fetched: snapshot, failedPolls: 0 }, { type: "confirmed", at });
  if (state.adoptNext) {
    const adopted: StreamState = {
      ...state,
      cursor: snapshot,
      series: [...state.series, { seq: snapshot.seq, gap: true }],
      adoptNext: false,
      reopening: false,
    };
    if (isTerminal(snapshot.state)) return { state: { ...adopted, done: true }, effects: stop };
    const open: StreamEffect = { type: "open", after: snapshot.seq };
    return adopted.polling
      ? { state: connect(adopted, { type: "polling" }), effects: [{ type: "timer", id: "poll", ms: POLL_MS }] }
      : { state: adopted, effects: [open, silence] };
  }
  if (state.polling) {
    const polled = connect(state, { type: "polling" });
    // The run ended while the stream was down: a poll carries no events, so the rest are still to be read.
    if (isTerminal(snapshot.state) && state.hasEventSource && snapshot.seq > state.cursor.seq) {
      return {
        state: { ...polled, polling: false, streamErrors: 0 },
        effects: [{ type: "clearTimers" }, { type: "open", after: state.cursor.seq }, silence],
      };
    }
    if (isTerminal(snapshot.state)) return { state: { ...polled, done: true }, effects: stop };
    return { state: polled, effects: [{ type: "timer", id: "poll", ms: POLL_MS }] };
  }
  if (snapshot.seq > state.cursor.seq) {
    return { state, effects: [{ type: "closeStream" }, { type: "open", after: state.cursor.seq }, silence] };
  }
  return { state, effects: [silence] };
}

export function streamStep(s: StreamState, i: StreamInput): Step {
  if (s.done) return { state: s, effects: [] };
  switch (i.type) {
    case "start":
      if (i.hasEventSource) return { state: s, effects: [{ type: "open", after: s.cursor.seq }, silence] };
      return {
        state: connect({ ...s, hasEventSource: false, polling: true }, { type: "polling" }),
        effects: [{ type: "timer", id: "poll", ms: POLL_MS }],
      };
    case "event":
      return applyEvent(s, i.event, i.at);
    case "streamError": {
      if (s.polling) return { state: s, effects: [{ type: "closeStream" }, { type: "timer", id: "retry", ms: RETRY_MS }] };
      const streamErrors = s.streamErrors + 1;
      if (streamErrors < MAX_STREAM_ERRORS) return { state: { ...s, streamErrors }, effects: [] };
      return {
        state: connect({ ...s, streamErrors: 0, polling: true, failedPolls: 0, reopening: false }, { type: "polling" }),
        effects: [...stop, { type: "timer", id: "poll", ms: POLL_MS }, { type: "timer", id: "retry", ms: RETRY_MS }],
      };
    }
    case "timer":
      return { state: s, effects: i.id === "retry" ? [{ type: "open", after: s.cursor.seq }] : [get] };
    case "snapshot":
      return applySnapshot(s, i.snapshot, i.at);
    case "snapshotFailed": {
      const failed = connect(s, { type: "failed" });
      if (!s.polling) return { state: failed, effects: [silence] };
      const failedPolls = s.failedPolls + 1;
      const ms = Math.min(15000, POLL_MS * 2 ** failedPolls * (0.75 + i.rand / 2));
      return { state: { ...failed, failedPolls }, effects: [{ type: "timer", id: "poll", ms }] };
    }
    case "offline":
      return { state: connect({ ...s, reopening: false, adoptNext: false }, { type: "offline" }), effects: stop };
    case "online": {
      if (s.connectivity.status !== "offline") return { state: s, effects: [] };
      const back = connect({ ...s, polling: !s.hasEventSource, streamErrors: 0, failedPolls: 0 }, { type: "online" });
      if (!s.hasEventSource) return { state: back, effects: [{ type: "timer", id: "poll", ms: POLL_MS }] };
      return { state: back, effects: [{ type: "open", after: s.cursor.seq }, silence] };
    }
    case "close":
      return { state: { ...s, done: true }, effects: stop };
  }
}
