import { describe, expect, it } from "vitest";
import { createApi, createClientLog, type ApiError } from "@bstudio/web-client";
import { startTestServer } from "../../../../tests/web/testServer.ts";
import { perform, runFlow, type Effect, type Flow, type Reply } from "./flow.ts";

const api = (baseUrl: string) => createApi({
  baseUrl, fetchImpl: fetch, log: createClientLog({ level: "info", now: () => 0 }), onServerVersion: () => {}, sleep: async () => {},
});
const problem = { type: "about:blank", title: "t", status: 404, code: "not_found", detail: "d", traceId: "tr", recoverable: false, issues: [] };
const error: ApiError = { code: "not_found", status: 404, traceId: "tr", message: "d", recoverable: false, issues: [] };

const two: Flow<number> = (replies) => {
  const last = replies.at(-1);
  if (last && !last.ok) return { error: last.error };
  if (replies.length === 0) return { effect: { call: "getAttempt", args: ["a"] } };
  if (replies.length === 1) return { effect: { call: "listArtifacts", args: ["a"] } };
  return { done: replies.length };
};

async function run(replies: Reply[], flow: Flow<number>) {
  const calls: Effect["call"][] = [];
  const result = await runFlow(async (e) => {
    calls.push(e.call);
    return replies[calls.length - 1] as Reply;
  }, flow);
  return { calls, result };
}

describe("runFlow", () => {
  const ok: Reply = { ok: true, value: 1 };
  const bad: Reply = { ok: false, error };

  it("makes the calls in order", async () => {
    expect(await run([ok, ok], two)).toEqual({ calls: ["getAttempt", "listArtifacts"], result: { ok: true, value: 2 } });
  });

  it("stops at an error, unless the flow goes on", async () => {
    expect(await run([bad], two)).toEqual({ calls: ["getAttempt"], result: bad });
    const forgiving: Flow<number> = (r) => (r.length === 0 ? { effect: { call: "capabilities", args: [] } } : { done: 7 });
    expect(await run([bad], forgiving)).toEqual({ calls: ["capabilities"], result: { ok: true, value: 7 } });
  });
});

describe("perform", () => {
  it("calls the method with its arguments and options", async () => {
    const server = await startTestServer({ "PATCH /api/v1/projects/p": [{ status: 404, json: problem }] });
    try {
      const reply = await perform(api(server.url), null, { call: "updateProject", args: ["p", { name: "n" }, { ifMatch: 3 }] });
      expect(reply).toEqual({ ok: false, error });
      expect(server.requests[0]).toMatchObject({ method: "PATCH", path: "/api/v1/projects/p", body: { name: "n" } });
      expect(server.requests[0]?.headers["if-match"]).toBe("3");
    } finally {
      await server.close();
    }
  });

  it("has no rows without a reader", async () => {
    const reply = await perform(api("http://127.0.0.1:1"), null, { call: "rows", args: [] });
    expect(reply).toMatchObject({ ok: false, error: { code: "unavailable", status: null } });
  });
});

it("reads rows without a signal of its own", async () => {
  const seen: AbortSignal[] = [];
  const client = { rows: async (_a: unknown, _o: number, _c: number, signal: AbortSignal) => { seen.push(signal); return { ok: false, error: "integrity" }; } };
  const reply = await perform(api("http://127.0.0.1:1"), client as never, { call: "rows", args: [{} as never, 0, 1] } as never);
  expect(reply).toMatchObject({ ok: false, error: { code: "integrity" } });
  expect(seen[0]!.aborted).toBe(false);
});
