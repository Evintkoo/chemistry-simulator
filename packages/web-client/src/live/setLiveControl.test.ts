import { afterEach, expect, it } from "vitest";
import { startTestServer, type TestServer } from "../../../../tests/web/testServer.ts";
import { setLiveControl } from "./setLiveControl.ts";

let server: TestServer;
afterEach(() => server.close());

it("puts the control and reports a final run", async () => {
  const problem = { type: "about:blank", title: "t", status: 409, code: "conflict", detail: "final", traceId: "tr", recoverable: false, issues: [] };
  server = await startTestServer({ "PUT /api/v1/attempts/a1/live-control": [{ status: 204 }, { status: 409, json: problem }] });
  const control = { paused: false, stepsPerSecond: 600 };
  expect(await setLiveControl("a1", control, { baseUrl: server.url })).toEqual({ ok: true, value: undefined });
  expect(server.requests[0]?.body).toEqual(control);
  expect(await setLiveControl("a1", control, { baseUrl: server.url })).toMatchObject({ ok: false, error: { code: "conflict" } });
  expect(await setLiveControl("a1", control, { baseUrl: "http://127.0.0.1:1" })).toMatchObject({ ok: false, error: { code: "network" } });
});

it("rejects when cancelled, and asks its own origin by default, which a process has none of", async () => {
  server = await startTestServer({});
  const control = { paused: true, stepsPerSecond: 1 };
  const abort = new AbortController();
  abort.abort();
  await expect(setLiveControl("a1", control, { baseUrl: server.url, signal: abort.signal })).rejects.toThrow("aborted");
  expect(await setLiveControl("a1", control)).toMatchObject({ ok: false, error: { code: "network" } });
});
