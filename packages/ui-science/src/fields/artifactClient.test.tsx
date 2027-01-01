/// <reference path="../../../../tests/web/commands.d.ts" />
import { afterEach, expect, it } from "vitest";
import { commands } from "vitest/browser";
import { createArtifactClient } from "./artifactClient.ts";
import type { ReadErrorCode } from "./rows.ts";
import { artifact, counting, headers } from "./testdata/artifact.ts";

const ids: number[] = [];
const clients: { dispose(): void }[] = [];
afterEach(async () => {
  for (const client of clients.splice(0)) client.dispose();
  for (const id of ids.splice(0)) await commands.stopServer(id);
});

type Reply = Parameters<typeof commands.startServer>[0][string][number];
const bytes = (from: number, to: number) => Array.from(counting(36).subarray(from, to));
const frame = (offset: number): Reply => ({ status: 200, headers: headers(offset), bytes: bytes(offset * 72, (offset + 1) * 72) });
const worker = () => new Worker(new URL("./artifact.worker.ts", import.meta.url), { type: "module" });
const signal = () => new AbortController().signal;

async function setup(routes: Record<string, Reply[]>, url?: string) {
  const server = await commands.startServer(routes);
  ids.push(server.id);
  const rejected: ReadErrorCode[] = [];
  const client = createArtifactClient(worker(), (code) => rejected.push(code), url ?? server.url);
  clients.push(client);
  return { client, rejected };
}

it("reads exact values, two artifacts at once", async () => {
  const { client, rejected } = await setup({
    "GET /api/v1/artifacts/f1/data": [frame(2)],
    "GET /api/v1/artifacts/f2/data": [frame(0)],
  });
  const [a, b] = await Promise.all([
    client.rows(artifact(), 2, 1, signal()),
    client.rows(artifact({ id: "f2" }), 0, 1, signal()),
  ]);
  expect(a.ok && Array.from(a.value)).toEqual([18, 19, 20, 21, 22, 23, 24, 25, 26]);
  expect(b.ok && Array.from(b.value)).toEqual([0, 1, 2, 3, 4, 5, 6, 7, 8]);
  expect(rejected).toEqual([]);
});

it("reports an integrity failure once", async () => {
  const problem = { type: "about:blank", title: "t", status: 500, code: "integrity", detail: "d", traceId: "tr", recoverable: false, issues: [] };
  const { client, rejected } = await setup({ "GET /api/v1/artifacts/f1/data": [{ status: 500, json: problem }] });
  expect(await client.rows(artifact(), 0, 1, signal())).toEqual({ ok: false, error: "integrity" });
  expect(rejected).toEqual(["integrity"]);
});

it("rejects an aborted call without reporting it", async () => {
  const { client, rejected } = await setup({ "GET /api/v1/artifacts/f1/data": [{ status: 200, hang: true }] });
  const controller = new AbortController();
  const pending = client.rows(artifact(), 0, 1, controller.signal);
  controller.abort();
  await expect(pending).rejects.toThrow();
  expect(rejected).toEqual([]);
});

it("gives http on a dead port", async () => {
  const { client } = await setup({}, "http://127.0.0.1:1");
  expect(await client.rows(artifact(), 0, 1, signal())).toEqual({ ok: false, error: "http" });
});

it("rejects what is pending on dispose", async () => {
  const { client } = await setup({ "GET /api/v1/artifacts/f1/data": [{ status: 200, hang: true }] });
  const pending = client.rows(artifact(), 0, 1, signal());
  client.dispose();
  await expect(pending).rejects.toThrow("disposed");
});

it("ignores a reply nobody waits for, refuses an aborted or disposed call, and fails when its worker does", async () => {
  const broken = new Worker("/no-such-worker.js", { type: "module" });
  const client = createArtifactClient(broken, () => {});
  clients.push(client);
  broken.dispatchEvent(new MessageEvent("message", { data: { id: 99, result: { ok: true } } }));
  await expect(client.rows(artifact(), 0, 1, AbortSignal.abort(new Error("stopped")))).rejects.toThrow("stopped");
  await expect(client.rows(artifact(), 0, 1, signal())).rejects.toThrow("artifact worker failed");
  client.dispose();
  await expect(client.rows(artifact(), 0, 1, signal())).rejects.toThrow("artifact client disposed");
});
