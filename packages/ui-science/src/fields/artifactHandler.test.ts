import { afterEach, expect, it } from "vitest";
import { type Reply, startTestServer, type TestServer } from "../../../../tests/web/testServer.ts";
import { createArtifactHandler } from "./artifactHandler.ts";
import { artifact, counting, headers } from "./testdata/artifact.ts";

let server: TestServer;
afterEach(() => server.close());

async function setup(reply: Reply) {
  server = await startTestServer({ "GET /api/v1/artifacts/f1/data": [reply] });
  const posted: { message: { id: number; result: { ok: boolean; value?: Float64Array; error?: string } }; transfer: unknown[] }[] = [];
  const handle = createArtifactHandler((m, transfer = []) => posted.push({ message: m as never, transfer }), fetch);
  const send = (data: object) => handle({ data } as MessageEvent);
  const read = { type: "read", id: 1, baseUrl: server.url, artifact: artifact(), offset: 1, count: 2 };
  return { posted, send, read };
}

it("posts the frames with their buffer transferred", async () => {
  const { posted, send, read } = await setup({ status: 200, headers: headers(1), bytes: counting(36).subarray(72, 216) });
  send(read);
  await expect.poll(() => posted.length).toBe(1);
  const value = posted[0]!.message.result.value!;
  expect(Array.from(value)).toEqual(Array.from({ length: 18 }, (_, i) => i + 9));
  expect(server.requests[0]?.query).toEqual({ offset: "1", count: "2" });
  expect(posted[0]!.transfer).toEqual([value.buffer]);
});

it("posts an integrity failure", async () => {
  const problem = { type: "about:blank", title: "t", status: 500, code: "integrity", detail: "d", traceId: "tr", recoverable: false, issues: [] };
  const { posted, send, read } = await setup({ status: 500, json: problem });
  send(read);
  await expect.poll(() => posted[0]?.message.result).toEqual({ ok: false, error: "integrity" });
});

it("posts nothing after an abort", async () => {
  const { posted, send, read } = await setup({ status: 200, hang: true });
  send(read);
  await expect.poll(() => server.requests.length).toBe(1);
  send({ type: "abort", id: 1 });
  await new Promise((resolve) => setTimeout(resolve, 100));
  expect(posted).toEqual([]);
});

it("answers http when a read cannot even start, and drops a result that was aborted", async () => {
  const { posted, send, read } = await setup({ status: 200, headers: headers(1), bytes: counting(36).subarray(72, 216) });
  send({ ...read, id: 5, artifact: null });
  await expect.poll(() => posted.map((p) => [p.message.id, p.message.result.error])).toEqual([[5, "http"]]);
  // Nothing to read resolves at once; the abort arrives before the reply is posted.
  send({ ...read, id: 6, count: 0 });
  send({ type: "abort", id: 6 });
  send({ type: "abort", id: 99 });
  await new Promise((resolve) => setTimeout(resolve, 50));
  expect(posted).toHaveLength(1);
});
