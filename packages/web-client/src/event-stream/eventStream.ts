import type { AttemptSnapshot, StreamEvent } from "@bstudio/contracts";
import type { Api } from "../api/endpoints.ts";
import { initialStream, type StreamEffect, type StreamInput, streamStep, type StreamView, streamView, type TimerId } from "./streamStep.ts";

const REOPEN_MS = 3000;
const EVENT_NAMES = ["phase", "metrics", "warning", "terminal", "resync"] as const;

type Input = StreamInput extends infer I ? (I extends StreamInput ? Omit<I, "at"> : never) : never;

export function watchAttempt(o: {
  initial: AttemptSnapshot;
  api: Api;
  open(url: string): EventSource;
  timers: { set(fn: () => void, ms: number): number; clear(id: number): void };
  now(): number;
  onState(v: StreamView): void;
}): { close(): void } {
  const attemptId = o.initial.id;
  let state = initialStream(o.initial);
  let source: EventSource | null = null;
  const pending = new Map<TimerId, number>();
  const requests = new Map<AbortController, number>();
  let reopen: number | null = null;

  function dispatch(input: Input): void {
    const before = state;
    const step = streamStep(state, { ...input, at: o.now() } as StreamInput);
    state = step.state;
    if (state === before && step.effects.length === 0) return;
    const firstConfirmation = before.connectivity.lastConfirmedAt === null && state.connectivity.lastConfirmedAt !== null;
    if (state.connectivity.status !== before.connectivity.status || firstConfirmation) {
      o.api.log.info("client_stream_state", { attemptId, status: state.connectivity.status });
    }
    if (state.resyncs !== before.resyncs && state.resyncReason !== null) {
      o.api.log.debug("client_resync", { attemptId, code: state.resyncReason });
    }
    step.effects.forEach(run);
    o.onState(streamView(state));
  }

  function clearReopen(): void {
    if (reopen !== null) o.timers.clear(reopen);
    reopen = null;
  }

  function closeSource(): void {
    clearReopen();
    source?.close();
    source = null;
  }

  function openSource(after: number): void {
    closeSource();
    const opened = o.open(o.api.eventsUrl(attemptId, after));
    source = opened;
    for (const name of EVENT_NAMES) {
      opened.addEventListener(name, (message) => {
        if (source !== opened) return;
        let event: StreamEvent;
        try {
          event = JSON.parse((message as MessageEvent<string>).data) as StreamEvent;
        } catch {
          dispatch({ type: "streamError" });
          return;
        }
        dispatch({ type: "event", event });
      });
    }
    opened.addEventListener("error", () => {
      if (source !== opened) return;
      dispatch({ type: "streamError" });
      // A closed source (an HTTP error reply) never reconnects by itself.
      if (source === opened && opened.readyState === 2) {
        reopen = o.timers.set(() => {
          reopen = null;
          // Every change of source clears this timer first, so `opened` is still the source.
          openSource(state.cursor.seq);
        }, REOPEN_MS);
      }
    });
  }

  async function fetchSnapshot(timeoutMs: number): Promise<void> {
    const controller = new AbortController();
    requests.set(controller, o.timers.set(() => controller.abort(), timeoutMs));
    let snapshot: AttemptSnapshot | null = null;
    try {
      const reply = await o.api.getAttempt(attemptId, { signal: controller.signal });
      if (reply.ok) snapshot = reply.value;
    } catch {
      // Timed out or closed: a failed snapshot either way.
    }
    const timer = requests.get(controller);
    if (timer !== undefined) o.timers.clear(timer);
    requests.delete(controller);
    if (snapshot === null) dispatch({ type: "snapshotFailed", rand: Math.random() });
    else dispatch({ type: "snapshot", snapshot });
  }

  function clearTimer(id: TimerId): void {
    const timer = pending.get(id);
    if (timer !== undefined) o.timers.clear(timer);
    pending.delete(id);
  }

  function run(effect: StreamEffect): void {
    switch (effect.type) {
      case "open":
        openSource(effect.after);
        break;
      case "closeStream":
        closeSource();
        break;
      case "get":
        void fetchSnapshot(effect.timeoutMs);
        break;
      case "timer":
        clearTimer(effect.id);
        pending.set(effect.id, o.timers.set(() => {
          pending.delete(effect.id);
          dispatch({ type: "timer", id: effect.id });
        }, effect.ms));
        break;
      case "clearTimers":
        for (const id of [...pending.keys()]) clearTimer(id);
        break;
    }
  }

  const online = () => dispatch({ type: "online" });
  const offline = () => dispatch({ type: "offline" });
  globalThis.addEventListener("online", online);
  globalThis.addEventListener("offline", offline);

  dispatch({ type: "start", hasEventSource: typeof EventSource !== "undefined" });

  return {
    close(): void {
      globalThis.removeEventListener("online", online);
      globalThis.removeEventListener("offline", offline);
      const step = streamStep(state, { type: "close", at: o.now() });
      state = step.state;
      // A stream that ended by itself has nothing left to clear except a request in flight.
      step.effects.forEach(run);
      closeSource();
      for (const [controller, timer] of requests) {
        o.timers.clear(timer);
        controller.abort();
      }
      requests.clear();
    },
  };
}
