import * as fc from "fast-check";
import { describe, expect, it } from "vitest";
import type { ProjectDraft } from "@bstudio/contracts";
import { createApi, createClientLog } from "@bstudio/web-client";
import { frozen } from "../../../app/testModules.ts";
import { createDraftSync, draftSyncStep, hasUnsent, initialSync, loadDraft, type SyncEffect, type SyncEvent, type SyncState, type SyncStatus } from "./draftSync.ts";

const draft = (rowVersion: number, structure: ProjectDraft["structure"] = null, recipe: ProjectDraft["recipe"] = null): ProjectDraft =>
  ({ projectId: "p", rowVersion, updatedAt: null, structure, recipe });
const saved: SyncState = initialSync;
const edit: SyncEvent = { type: "edit", section: "structure", value: { a: 1 } };
const timer: SyncEvent = { type: "timer" };
const conflicted: SyncState = { status: "conflict", rowVersion: 1, structure: { mine: 1 }, recipe: null, dirty: true, server: draft(4, { theirs: 1 }) };

function run(state: SyncState, events: SyncEvent[]): { state: SyncState; effects: SyncEffect[] } {
  const effects: SyncEffect[] = [];
  for (const e of events) {
    const step = draftSyncStep(frozen(structuredClone(state)), e);
    state = step.state;
    effects.push(...step.effects);
  }
  return { state, effects };
}
const puts = (effects: SyncEffect[]) => effects.filter((e) => e.type === "put");

describe("draftSyncStep", () => {
  it("schedules 2000 ms after an edit", () => {
    expect(draftSyncStep(saved, edit).effects).toEqual([{ type: "cancel" }, { type: "schedule", ms: 2000 }]);
  });

  it("keeps one put in flight and sends nothing in conflict", () => {
    expect(puts(run(saved, [edit, timer, edit, timer]).effects)).toHaveLength(1);
    expect(puts(run(conflicted, [edit, timer, { type: "online" }]).effects)).toHaveLength(0);
  });

  it("sends both sections with the new row version", () => {
    const recipe: SyncEvent = { type: "edit", section: "recipe", value: { r: 1 } };
    const second = run(saved, [edit, recipe, timer, { type: "ok", draft: draft(1) }, edit, timer]);
    expect(puts(second.effects)).toHaveLength(2);
    expect(puts(second.effects)[1]).toEqual({ type: "put", rowVersion: 1, body: { structure: { a: 1 }, recipe: { r: 1 } } });
    const committed = run(second.state, [{ type: "ok", draft: draft(2) }, { type: "edit", section: "structure", value: null }, timer]);
    expect(puts(committed.effects)).toEqual([{ type: "put", rowVersion: 2, body: { structure: null, recipe: { r: 1 } } }]);
  });

  it("resolves a conflict only on request", () => {
    const keep = run(conflicted, [{ type: "keepMine" }]);
    expect(keep.effects).toEqual([{ type: "put", rowVersion: 4, body: { structure: { mine: 1 }, recipe: null } }]);
    expect(keep.state.status).toBe("saving");
    const use = run(conflicted, [{ type: "useServer" }]);
    expect(use.effects).toEqual([{ type: "cancel" }]);
    expect([use.state.status, use.state.structure, use.state.rowVersion]).toEqual(["saved", { theirs: 1 }, 4]);
  });

  it("keeps mine without reverting a section this tab never touched", () => {
    const base = draft(1, { a: 1, b: 2 }, { r: 1 });
    // The server may return the keys in another order: that is not a change of this tab.
    const loaded: SyncState = { ...saved, rowVersion: 1, structure: { b: 2, a: 1 }, recipe: { r: 1 }, server: base };
    const mine: SyncEvent = { type: "edit", section: "recipe", value: { r: 2 } };
    const theirs = draft(4, { a: 9 }, { r: 8 });
    const kept = run(loaded, [mine, timer, { type: "rejected" }, { type: "conflict", server: theirs }, { type: "keepMine" }]);
    expect(puts(kept.effects).at(-1)).toEqual({ type: "put", rowVersion: 4, body: { structure: { a: 9 }, recipe: { r: 2 } } });
  });

  it("flushes, retries and reads on a refusal", () => {
    const dirty = run(saved, [edit]).state;
    expect(run(dirty, [{ type: "flush" }]).effects.map((e) => e.type)).toEqual(["cancel", "put"]);
    expect(run(saved, [{ type: "flush" }]).effects).toEqual([]);
    const failed = run(dirty, [timer, { type: "error" }]).state;
    expect(failed.status).toBe("failed");
    expect(run(failed, [{ type: "online" }]).effects.map((e) => e.type)).toEqual(["put"]);
    expect(run(failed, [{ type: "flush" }]).effects.map((e) => e.type)).toEqual(["put"]);
    expect(run(failed, [edit]).effects.map((e) => e.type)).toEqual(["cancel", "schedule"]);
    expect(run(run(dirty, [timer]).state, [{ type: "rejected" }]).effects).toEqual([{ type: "get" }]);
    const statuses: SyncStatus[] = ["saved", "unsaved", "saving", "conflict", "failed"];
    expect(statuses.map((status) => hasUnsent({ ...saved, status }))).toEqual([false, true, true, true, true]);
  });

  it("turns an early edit of a stored section into a conflict", () => {
    const early = run(saved, [edit]).state;
    const loaded = run(early, [{ type: "loaded", draft: draft(3, { old: 1 }, { r: 1 }), edited: new Set(["structure"]) }]).state;
    expect([loaded.status, loaded.recipe, loaded.structure]).toEqual(["conflict", { r: 1 }, { a: 1 }]);
  });

  it("never loses the last edit (H12)", () => {
    const action = fc.oneof(
      fc.integer({ min: 0, max: 99 }).map((n) => ({ kind: "edit" as const, n })),
      fc.constantFrom("timer", "keepMine", "useServer", "reply", "fail", "outside", "online").map((kind) => ({ kind, n: 0 })),
    );
    fc.assert(fc.property(fc.array(action, { maxLength: 40 }), (actions) => {
      let state = saved;
      const server = { rowVersion: 0, structure: null as object | null };
      let pending: Extract<SyncEffect, { type: "put" }> | { type: "get" } | null = null;
      let last: object | null = null;
      const apply = (e: SyncEvent): void => {
        const step = draftSyncStep(state, e);
        state = step.state;
        for (const f of step.effects) {
          if (f.type === "put" || f.type === "get") {
            expect(pending).toBeNull();
            if (f.type === "put") expect(step.state.status).toBe("saving");
            pending = f;
          }
        }
      };
      const reply = (fail: boolean): void => {
        const request = pending;
        if (!request) return;
        pending = null;
        if (fail) return apply({ type: "error" });
        if (request.type === "get") return apply({ type: "conflict", server: draft(server.rowVersion, server.structure as ProjectDraft["structure"]) });
        if (request.rowVersion !== server.rowVersion) return apply({ type: "rejected" });
        server.rowVersion += 1;
        server.structure = request.body.structure;
        apply({ type: "ok", draft: draft(server.rowVersion, request.body.structure) });
      };
      for (const a of actions) {
        if (a.kind === "edit") {
          last = { n: a.n };
          apply({ type: "edit", section: "structure", value: last });
        } else if (a.kind === "reply") reply(false);
        else if (a.kind === "fail") reply(true);
        else if (a.kind === "outside") { server.rowVersion += 1; server.structure = { outside: server.rowVersion }; }
        else {
          // Choosing the server's draft gives up mine on purpose.
          if (a.kind === "useServer" && state.status === "conflict") last = null;
          apply({ type: a.kind as "timer" | "keepMine" | "useServer" | "online" });
        }
      }
      for (let i = 0; i < 20 && state.status !== "saved"; i++) {
        if (pending) reply(false);
        else if (state.status === "conflict") apply({ type: "keepMine" });
        else apply({ type: "flush" });
      }
      expect(state.status).toBe("saved");
      if (last) expect(server.structure).toEqual(last);
    }), { numRuns: 1000, seed: 12 });
  });
});

describe("loadDraft", () => {
  it("applies a matching section and only offers a stale one", () => {
    const d = draft(1, { baseRevisionId: "s1", value: { a: 1 } }, { baseRevisionId: "old", value: { r: 1 } });
    expect(loadDraft(d, { structure: "s1", recipe: "r2" })).toEqual({ apply: { structure: { a: 1 } }, offer: { recipe: { r: 1 } } });
    expect(loadDraft(draft(0), { structure: null, recipe: null })).toEqual({ apply: {}, offer: {} });
  });
});

describe("createDraftSync", () => {
  it("fails visibly against a dead server and warns on leaving", async () => {
    const log = createClientLog({ level: "info", now: () => 0 });
    const api = createApi({ baseUrl: "http://127.0.0.1:1", fetchImpl: fetch, log, onServerVersion: () => {}, sleep: async () => {} });
    const target = new EventTarget();
    let status: SyncStatus = "saved";
    let resolve = () => {};
    const failed = new Promise<void>((r) => { resolve = r; });
    const sync = createDraftSync({
      api, projectId: "p", target, timers: { set: () => 1, clear: () => {} },
      onState: (s) => { status = s.status; if (status === "failed") resolve(); },
    });
    sync.edit("structure", { a: 1 });
    sync.flush();
    await failed;
    const leaving = new Event("beforeunload", { cancelable: true });
    target.dispatchEvent(leaving);
    expect(leaving.defaultPrevented).toBe(true);
    expect(log.entries().filter((e) => e.event === "client_draft_state")).toHaveLength(1);
    sync.close();
    const after = new Event("beforeunload", { cancelable: true });
    target.dispatchEvent(after);
    expect(after.defaultPrevented).toBe(false);
  });
});
