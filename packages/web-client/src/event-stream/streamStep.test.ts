import { describe, expect, it } from "vitest";
import { metrics, phase, resync, snapshot, terminal, warning } from "../testdata/snapshot.ts";
import { initialStream, type StreamEffect, type StreamInput, type StreamState, streamStep, streamView } from "./streamStep.ts";

type Input = StreamInput extends infer I ? (I extends StreamInput ? Omit<I, "at"> & { at?: number } : never) : never;

function machine(seq = 0) {
  let state: StreamState = initialStream(snapshot(seq));
  const send = (input: Input): readonly StreamEffect[] => {
    const step = streamStep(state, { at: 0, ...input } as StreamInput);
    state = step.state;
    return step.effects;
  };
  return { send, view: () => streamView(state) };
}

const sil: StreamEffect = { type: "timer", id: "silence", ms: 15000 };
const get: StreamEffect = { type: "get", timeoutMs: 5000 };
const close: StreamEffect = { type: "closeStream" };
const clear: StreamEffect = { type: "clearTimers" };
const open = (after: number): StreamEffect => ({ type: "open", after });
const poll = (ms: number): StreamEffect => ({ type: "timer", id: "poll", ms });
const retry: StreamEffect = { type: "timer", id: "retry", ms: 60000 };

const start: Input = { type: "start", hasEventSource: true };
const ev = (event: ReturnType<typeof phase>): Input => ({ type: "event", event });
const silence: Input = { type: "timer", id: "silence" };
const streamError: Input = { type: "streamError" };

function polling() {
  const m = machine();
  m.send(start);
  m.send(streamError);
  m.send(streamError);
  return { ...m, third: m.send(streamError) };
}

describe("streamStep", () => {
  it("opens from 0 and rearms on each event", () => {
    const m = machine();
    expect(m.send(start)).toEqual([open(0), sil]);
    expect(m.send(ev(phase(1)))).toEqual([sil]);
  });

  it("goes stale when silence is followed by a failed snapshot", () => {
    const m = machine();
    m.send(start);
    m.send(ev(phase(1)));
    expect(m.send({ ...silence, at: 15000 })).toEqual([get]);
    expect(m.send({ type: "snapshotFailed", rand: 0.5, at: 20000 })).toEqual([sil]);
    expect(m.view().connectivity).toEqual({ status: "stale", lastConfirmedAt: 0 });
  });

  it("reopens only when the fetched snapshot is ahead", () => {
    const m = machine();
    m.send(start);
    m.send(ev(phase(1)));
    m.send(silence);
    expect(m.send({ type: "snapshot", snapshot: snapshot(3) })).toEqual([close, open(1), sil]);
    m.send(silence);
    expect(m.send({ type: "snapshot", snapshot: snapshot(1) })).toEqual([sil]);
  });

  it("shows whichever of replay and snapshot is further", () => {
    const m = machine(10);
    m.send(start);
    m.send(ev(phase(1)));
    expect(m.view().snapshot).toEqual(snapshot(10));
    m.send({ type: "snapshot", snapshot: snapshot(12) });
    expect(m.view().snapshot).toEqual(snapshot(12));
  });

  it("adopts the snapshot after a server resync and marks the gap", () => {
    const m = machine();
    m.send(start);
    m.send(ev(metrics(1)));
    m.send(ev(metrics(2)));
    expect(m.send(ev(resync(3)))).toEqual([close, get]);
    expect(m.send({ type: "snapshot", snapshot: snapshot(8) })).toEqual([open(8), sil]);
    m.send(ev(metrics(9)));
    expect(m.view().series).toEqual([
      { seq: 1, step: 1, values: { e: 1 } }, { seq: 2, step: 2, values: { e: 2 } }, { seq: 8, gap: true }, { seq: 9, step: 9, values: { e: 9 } },
    ]);
  });

  it("reopens once for a gap", () => {
    const m = machine();
    m.send(start);
    m.send(ev(phase(1)));
    expect(m.send(ev(phase(3)))).toEqual([close, open(1)]);
    expect(m.send(ev(phase(4)))).toEqual([]);
  });

  it("needs three stream errors in a row to poll", () => {
    const m = machine();
    m.send(start);
    expect(m.send(streamError)).toEqual([]);
    expect(m.send(streamError)).toEqual([]);
    expect(m.send(ev(phase(1)))).toEqual([sil]);
    expect(m.send(streamError)).toEqual([]);
    expect(m.send(streamError)).toEqual([]);
    const p = polling();
    expect(p.third).toEqual([close, clear, poll(2000), retry]);
    expect(p.view().connectivity.status).toBe("polling");
  });

  it("polls, and backs off while polls fail", () => {
    const m = polling();
    expect(m.send({ type: "timer", id: "poll" })).toEqual([get]);
    expect(m.send({ type: "snapshot", snapshot: snapshot(0) })).toEqual([poll(2000)]);
    const waits = [1, 2, 3, 4].map(() => m.send({ type: "snapshotFailed", rand: 0.5 }));
    expect(waits).toEqual([[poll(4000)], [poll(8000)], [poll(15000)], [poll(15000)]]);
    expect(polling().send({ type: "snapshotFailed", rand: 0 })).toEqual([poll(3000)]);
  });

  it("returns to the stream on retry", () => {
    const m = polling();
    expect(m.send({ type: "timer", id: "retry" })).toEqual([open(0)]);
    expect(m.send(ev(phase(1)))).toEqual([clear, sil]);
    expect(m.view().connectivity.status).toBe("live");
  });

  it("polls without EventSource", () => {
    expect(machine().send({ type: "start", hasEventSource: false })).toEqual([poll(2000)]);
  });

  it("closes while offline and reopens online", () => {
    const m = machine();
    m.send(start);
    expect(m.send({ type: "offline" })).toEqual([close, clear]);
    expect(m.view().connectivity.status).toBe("offline");
    expect(m.send({ type: "online" })).toEqual([open(0), sil]);
    expect(m.view().connectivity.status).toBe("stale");
  });

  it.each([ev(terminal(1)), { type: "close" } as Input])("stops for good: %o", (input) => {
    const m = machine();
    m.send(start);
    expect(m.send(input)).toEqual([close, clear]);
    expect(m.send(silence)).toEqual([]);
  });

  it("ends when the snapshot adopted after a resync, or a polled one, is terminal", () => {
    const m = machine();
    m.send(start);
    m.send(ev(resync(1)));
    expect(m.send({ type: "snapshot", snapshot: snapshot(8, { state: "succeeded" }) })).toEqual([close, clear]);
    expect(m.send(silence)).toEqual([]);
    const p = polling();
    expect(p.send({ type: "snapshot", snapshot: snapshot(0, { state: "failed" }) })).toEqual([close, clear]);
    expect(p.send({ type: "timer", id: "poll" })).toEqual([]);
  });

  it("reads the events it missed when the run ended while it only polled", () => {
    const p = polling();
    expect(p.send({ type: "snapshot", snapshot: snapshot(2, { state: "succeeded" }) })).toEqual([clear, open(0), sil]);
    expect(p.view().snapshot.state).toBe("succeeded");
    expect(p.send(ev(metrics(1)))).toEqual([sil]);
    expect(p.send(ev(terminal(2)))).toEqual([close, clear]);
    expect(p.view().series).toHaveLength(1);
    expect(p.view().connectivity.status).toBe("live");
  });

  it("keeps polling when the stream fails while it polls, or a resync was pending", () => {
    const p = polling();
    expect(p.send(streamError)).toEqual([close, retry]);
    const m = machine();
    m.send(start);
    m.send(ev(resync(1)));
    for (let i = 0; i < 3; i += 1) m.send(streamError);
    expect(m.send({ type: "snapshot", snapshot: snapshot(8) })).toEqual([poll(2000)]);
    expect(m.view().connectivity.status).toBe("polling");
    expect(m.view().series).toEqual([{ seq: 8, gap: true }]);
  });

  it("only rearms on an event it has seen", () => {
    const m = machine();
    m.send(start);
    m.send(ev(phase(1)));
    expect(m.send(ev(phase(1)))).toEqual([sil]);
  });

  it("ignores online while it is not offline, and polls again without EventSource", () => {
    const m = machine();
    m.send(start);
    expect(m.send({ type: "online" })).toEqual([]);
    const p = machine();
    p.send({ type: "start", hasEventSource: false });
    p.send({ type: "offline" });
    expect(p.send({ type: "online" })).toEqual([poll(2000)]);
    expect(p.view().connectivity.status).not.toBe("offline");
  });

  it("keeps the codes of the warnings", () => {
    const m = machine();
    m.send(start);
    m.send(ev(warning(1)));
    expect(m.view().warnings).toEqual(["drift"]);
  });
});
