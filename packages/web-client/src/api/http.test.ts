import { afterEach, describe, expect, it } from "vitest";
import { type Routes, startTestServer, type TestServer } from "../../../../tests/web/testServer.ts";
import { createClientLog } from "../clientLog.ts";
import { createHttp } from "./http.ts";

let server: TestServer | undefined;
afterEach(async () => {
  await server?.close();
  server = undefined;
});

async function setup(routes: Routes) {
  server = await startTestServer(routes);
  const log = createClientLog({ level: "info", now: () => 0 });
  const versions: string[] = [];
  const send = createHttp({
    baseUrl: server.url, fetchImpl: fetch, log, onServerVersion: (v) => versions.push(v), sleep: async () => {},
  });
  return { send, log, versions, requests: server.requests };
}

const problem = {
  status: 503,
  json: { type: "about:blank", title: "t", status: 503, code: "unavailable", detail: "d", traceId: "tr", recoverable: true, issues: [] },
};

describe("http", () => {
  it("retries a GET twice on 503, then logs once", async () => {
    const { send, log, requests } = await setup({ "GET /x": [problem] });
    const result = await send({ method: "GET", path: "/x", route: "/x" });
    expect(result).toMatchObject({ ok: false, error: { code: "unavailable", status: 503, traceId: "tr" } });
    expect(requests).toHaveLength(3);
    expect(log.entries()).toEqual([
      { ts: 0, level: "info", event: "client_api_error", code: "unavailable", status: 503, traceId: "tr", route: "/x" },
    ]);
  });

  it("never retries a mutation", async () => {
    const { send, requests } = await setup({ "POST /x": [problem] });
    await send({ method: "POST", path: "/x", route: "/x" });
    expect(requests).toHaveLength(1);
  });

  it("reports the server version", async () => {
    const { send, versions } = await setup({ "GET /x": [{ status: 204, headers: { "x-app-version": "b2" } }] });
    expect(await send({ method: "GET", path: "/x", route: "/x" })).toEqual({ ok: true, value: undefined });
    expect(versions).toEqual(["b2"]);
  });

  it("rejects an aborted call without logging", async () => {
    const { send, log } = await setup({ "GET /x": [{ status: 200, hang: true }] });
    const controller = new AbortController();
    const pending = send({ method: "GET", path: "/x", route: "/x", signal: controller.signal });
    controller.abort();
    await expect(pending).rejects.toThrow();
    expect(log.entries()).toEqual([]);
  });

  it("gives a network error on a dead port", async () => {
    const log = createClientLog({ level: "info", now: () => 0 });
    const send = createHttp({
      baseUrl: "http://127.0.0.1:1", fetchImpl: fetch, log, onServerVersion: () => {}, sleep: async () => {},
    });
    const result = await send({ method: "GET", path: "/x", route: "/x" });
    expect(result).toMatchObject({ ok: false, error: { code: "network", status: null } });
    expect(log.entries()).toHaveLength(1);
    expect(Object.keys(log.entries()[0] ?? {}).sort()).toEqual(["code", "event", "level", "route", "status", "traceId", "ts"]);
  });

  it("passes on a 503 health body, and nothing else that is a 503", async () => {
    const reply = (body: string, type = "application/json") =>
      ({ status: 503, headers: { "content-type": type }, bytes: [...new TextEncoder().encode(body)] });
    const cases: [ReturnType<typeof reply>, boolean][] = [
      [reply('{"status":"unavailable","checks":{}}'), true],
      [reply('{"status":"ok","checks":{}}'), true],
      [reply('{"status":"ok","checks":1}'), false],
      [reply('{"status":"down","checks":{}}'), false],
      [reply("{"), false],
      [reply('{"status":"ok","checks":{}}', "text/plain"), false],
      [{ status: 503, headers: {} as { "content-type": string }, bytes: [] }, false],
    ];
    const { send } = await setup(Object.fromEntries(cases.map(([r], i) => [`GET /h${i}`, [r]])));
    for (const [i, [, healthy]] of cases.entries()) {
      const result = await send({ method: "GET", path: `/h${i}`, route: "/h", health: true });
      expect(result.ok, `case ${i}`).toBe(healthy);
    }
  });

  it("waits between retries on its own clock when it is given none", async () => {
    const log = createClientLog({ level: "info", now: () => 0 });
    const send = createHttp({ baseUrl: "http://127.0.0.1:1", fetchImpl: fetch, log, onServerVersion: () => {} });
    const started = performance.now();
    expect(await send({ method: "GET", path: "/x", route: "/x" })).toMatchObject({ ok: false, error: { code: "network" } });
    // Two waits of at least half of 200 and 400 ms.
    expect(performance.now() - started).toBeGreaterThanOrEqual(290);
  });
});
