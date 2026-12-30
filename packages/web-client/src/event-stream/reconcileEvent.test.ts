import type { AttemptSnapshot, StreamEvent } from "@bstudio/contracts";
import * as fc from "fast-check";
import { describe, expect, it } from "vitest";
import { base, metrics, phase, snapshot, terminal, warning } from "../testdata/snapshot.ts";
import { isTerminal, reconcileEvent } from "./reconcileEvent.ts";

const s = snapshot(10);
const done = snapshot(10, { state: "succeeded" });

/** The test's own fold: shares no code with reconcileEvent. */
function inOrder(events: readonly StreamEvent[]): AttemptSnapshot {
  return events.reduce<AttemptSnapshot>((acc, e) => {
    const next = { ...acc, seq: e.seq };
    if (e.type === "phase") return { ...next, phase: e.phase, state: e.state };
    if (e.type === "metrics") return { ...next, progress: { step: e.step, total: e.total } };
    if (e.type === "terminal") return { ...next, state: e.state, validity: e.validity, errorCode: e.code };
    return next;
  }, snapshot(0));
}

/** Answers each resync by replaying the true events after the applied seq. */
function drive(received: readonly StreamEvent[], truth: readonly StreamEvent[]): AttemptSnapshot {
  let state = snapshot(0);
  const feed = (e: StreamEvent) => {
    const result = reconcileEvent(state, e);
    if (result.kind === "next") state = result.snapshot;
    return result.kind;
  };
  for (const e of received) {
    if (feed(e) === "resync") for (const replayed of truth.slice(state.seq)) feed(replayed);
  }
  return state;
}

const events = fc.tuple(fc.array(fc.constantFrom(phase, metrics, warning), { minLength: 1, maxLength: 20 }), fc.boolean())
  .map(([kinds, ends]) => {
    const list = kinds.map((make, i) => make(i + 1));
    return ends ? [...list, terminal(list.length + 1)] : list;
  });
const mutations = fc.array(fc.record({ kind: fc.constantFrom("duplicate", "swap", "drop"), at: fc.nat() }), { maxLength: 8 });

describe("reconcileEvent", () => {
  it("applies each event type", () => {
    expect(reconcileEvent(s, phase(11))).toEqual({ kind: "next", snapshot: { ...s, seq: 11, phase: "sampling", state: "running" } });
    expect(reconcileEvent(s, warning(11))).toEqual({ kind: "next", snapshot: { ...s, seq: 11 } });
    expect(reconcileEvent(s, { ...base(11), type: "metrics", step: 25, total: 100, values: {} }))
      .toEqual({ kind: "next", snapshot: { ...s, seq: 11, progress: { step: 25, total: 100 } } });
    expect(reconcileEvent(s, { ...base(11), type: "terminal", state: "nonconverged", validity: "partial", code: "x" }))
      .toEqual({ kind: "next", snapshot: { ...s, seq: 11, state: "nonconverged", validity: "partial", errorCode: "x" } });
  });

  it("drops duplicates and asks for a resync otherwise", () => {
    expect(reconcileEvent(s, phase(10)).kind).toBe("duplicate");
    expect(reconcileEvent(done, phase(10)).kind).toBe("duplicate");
    expect(reconcileEvent(s, phase(13))).toEqual({ kind: "resync", reason: "gap" });
    expect(reconcileEvent(s, { ...phase(11), attemptId: "other" })).toEqual({ kind: "resync", reason: "attempt_mismatch" });
    expect(reconcileEvent(s, { ...base(11), type: "resync" })).toEqual({ kind: "resync", reason: "server" });
    expect(reconcileEvent(done, phase(11))).toEqual({ kind: "resync", reason: "after_terminal" });
  });

  it("knows the terminal states", () => {
    expect(["succeeded", "failed", "cancelled", "interrupted", "nonconverged", "running"].map((x) => isTerminal(x as never)))
      .toEqual([true, true, true, true, true, false]);
  });

  it("T-M-S24 T-Q-S24 pure reconcile", () => {
    const frozen = Object.freeze(snapshot(10));
    const event = Object.freeze(metrics(11, null));
    const first = reconcileEvent(frozen, event);
    expect(reconcileEvent(frozen, event)).toEqual(first);
    expect(first).toMatchObject({ snapshot: { progress: { step: 11, total: null } } });
  });

  it("reaches the in-order snapshot whatever the delivery order", () => {
    fc.assert(
      fc.property(events, mutations, (truth, changes) => {
        // The last event is never touched: a lost tail is the silence watchdog's job, not this function's.
        const head = truth.slice(0, -1);
        for (const { kind, at } of changes) {
          if (head.length === 0) break;
          const i = at % head.length;
          const e = head[i] as StreamEvent;
          if (kind === "duplicate") head.splice(i, 0, e);
          else if (kind === "drop") head.splice(i, 1);
          else if (i + 1 < head.length) head.splice(i, 2, head[i + 1] as StreamEvent, e);
        }
        expect(drive([...head, truth.at(-1) as StreamEvent], truth)).toEqual(inOrder(truth));
      }),
      { numRuns: 1000, seed: 5 },
    );
  });
});
