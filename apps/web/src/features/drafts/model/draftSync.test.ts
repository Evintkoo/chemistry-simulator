import * as fc from "fast-check";
import { afterEach, describe, expect, it } from "vitest";
import type { ProjectDraft } from "@bstudio/contracts";
import { createApi, createClientLog } from "@bstudio/web-client";
import { startTestServer, type Routes, type TestServer } from "../../../../../../tests/web/testServer.ts";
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
/** The first request of a full run waits for a busy event loop: one second, the default, is not enough. */
const ARRIVES = { timeout: 4000 };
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

describe("createDraftSync against a server", () => {
  let server: TestServer | undefined;
  afterEach(async () => {
    await server?.close();
    server = undefined;
  });

  const route = "/api/v1/projects/p/draft";
  const stored = (rowVersion: number): ProjectDraft => ({ projectId: "p", rowVersion, updatedAt: null, structure: null, recipe: null });
  const reply = (status: number, code: string) => ({ status, json: {
    type: "about:blank", title: "t", status, code, detail: "d", traceId: "tr", recoverable: true, issues: [] } });

  async function started(routes: Routes) {
    server = await startTestServer(routes);
    const log = createClientLog({ level: "info", now: () => 0 });
    const api = createApi({ baseUrl: server.url, fetchImpl: fetch, log, onServerVersion: () => {}, sleep: async () => {} });
    const target = new EventTarget();
    const states: SyncState[] = [];
    const scheduled: (() => void)[] = [];
    const sync = createDraftSync({
      api, projectId: "p", target, onState: (s) => states.push(s),
      timers: { set: (fn) => scheduled.push(fn), clear: () => {} },
    });
    const sent = (method: string) => server!.requests.filter((r) => r.method === method);
    const logged = () => log.entries().filter((e) => e.event === "client_draft_state").map((e) => (e as { status?: string }).status);
    return { sync, target, states, scheduled, sent, logged };
  }

  it("saves when the autosave delay passes, and resolves once nothing is on its way", async () => {
    const t = await started({ [`GET ${route}`]: [{ status: 200, json: stored(0) }], [`PUT ${route}`]: [{ status: 200, json: stored(1) }] });
    await expect.poll(() => t.states.at(-1)?.server?.rowVersion, ARRIVES).toBe(0);
    expect(await t.sync.settled()).toBe("saved");
    t.sync.edit("structure", { a: 1 });
    t.scheduled.at(-1)!();
    // Edited while the put is in flight: sent at once, because somebody is waiting.
    t.sync.edit("structure", { a: 2 });
    expect(await t.sync.settled()).toBe("saved");
    expect(t.sent("PUT")).toHaveLength(2);
    t.sync.edit("recipe", { r: 1 });
    expect(await t.sync.settled()).toBe("saved");
    expect(t.sent("PUT")).toHaveLength(3);
    t.sync.close();
  });

  it("reads the server draft after a refusal, takes either side, and logs the change", async () => {
    const t = await started({
      [`GET ${route}`]: [{ status: 200, json: stored(0) }, { status: 200, json: stored(5) }],
      [`PUT ${route}`]: [reply(409, "conflict"), { status: 200, json: stored(6) }, reply(409, "conflict")],
    });
    await expect.poll(() => t.states.at(-1)?.server?.rowVersion, ARRIVES).toBe(0);
    t.sync.edit("structure", { a: 1 });
    expect(await t.sync.settled()).toBe("conflict");
    t.sync.keepMine();
    await expect.poll(() => t.states.at(-1)?.status, ARRIVES).toBe("saved");
    t.sync.edit("structure", { a: 2 });
    t.sync.flush();
    await expect.poll(() => t.states.at(-1)?.status, ARRIVES).toBe("conflict");
    t.sync.useServer();
    expect(t.states.at(-1)?.status).toBe("saved");
    expect(t.logged()).toEqual(["conflict", "saved", "conflict", "saved"]);
    t.sync.close();
  });

  it("fails when the draft that refused it cannot be read, and loads it again when back online", async () => {
    const t = await started({
      [`GET ${route}`]: [reply(500, "internal"), reply(500, "internal"), { status: 200, json: stored(3) }],
      [`PUT ${route}`]: [reply(409, "conflict"), { status: 200, json: stored(4) }],
    });
    await expect.poll(() => t.sent("GET").length, ARRIVES).toBe(1);
    t.sync.edit("structure", { a: 1 });
    expect(await t.sync.settled()).toBe("failed");
    t.target.dispatchEvent(new Event("online"));
    await expect.poll(() => t.states.at(-1)?.status, ARRIVES).toBe("saved");
    expect(t.sent("PUT")).toHaveLength(2);
    t.sync.close();
  });

  it("sends the last edit when it is closed, and one made in flight after that", async () => {
    const t = await started({
      [`GET ${route}`]: [{ status: 200, json: stored(0) }],
      [`PUT ${route}`]: [{ status: 200, json: stored(1) }, { status: 200, json: stored(2) }],
    });
    await expect.poll(() => t.states.at(-1)?.server?.rowVersion, ARRIVES).toBe(0);
    t.sync.edit("structure", { a: 1 });
    t.sync.close();
    t.sync.edit("structure", { a: 2 });
    await expect.poll(() => t.sent("PUT").length, ARRIVES).toBe(2);
    expect(t.sent("PUT")[1]!.body).toEqual({ structure: { a: 2 }, recipe: null });
  });
});

it("ignores replies that arrive when nothing is being saved, and keeps its own edit over a loaded one", () => {
  for (const e of [{ type: "error" }, { type: "rejected" }, { type: "ok", draft: draft(2) }] as SyncEvent[]) {
    expect(run(saved, [e])).toEqual({ state: saved, effects: [] });
  }
  const loaded = run(saved, [edit, { type: "loaded", draft: draft(3, null, { b: 2 }), edited: new Set(["recipe"]) }]);
  expect(loaded.state.structure).toBeNull();
  expect(loaded.state.recipe).toBeNull();
});

it("lets the page close once everything is saved, and does not load again while it has the server's draft", async () => {
  const server = await startTestServer({ "GET /api/v1/projects/p/draft": [{ status: 200, json: { ...draft(1), projectId: "p" } }] });
  const target = new EventTarget();
  const states: SyncState[] = [];
  const api = createApi({ baseUrl: server.url, fetchImpl: (url, init) => fetch(url, init), log: createClientLog({ level: "info", now: () => 0 }), onServerVersion: () => {} });
  const sync = createDraftSync({ api, projectId: "p", target, timers: { set: () => 1, clear: () => {} }, onState: (s) => states.push(s) });
  await expect.poll(() => states.length).toBe(1);
  expect(target.dispatchEvent(new Event("beforeunload", { cancelable: true }))).toBe(true);
  target.dispatchEvent(new Event("online"));
  expect(server.requests).toHaveLength(1);
  sync.close();
  await server.close();
});
