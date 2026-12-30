import { request } from "node:http";
import { expect, test } from "vitest";
import { artifactListMd } from "./fixtures.ts";
import { startTestServer } from "./testServer.ts";

test("scripted replies come in order and the last one repeats; requests are recorded", async () => {
  const server = await startTestServer({
    "POST /x": [
      { status: 500, json: { n: 1 } },
      { status: 502, json: { n: 2 } },
    ],
  });
  const post = async () => {
    const reply = await fetch(`${server.url}/x?q=a`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: '{"k":1}',
    });
    return [reply.status, await reply.json()];
  };
  expect(await post()).toEqual([500, { n: 1 }]);
  expect(await post()).toEqual([502, { n: 2 }]);
  expect(await post()).toEqual([502, { n: 2 }]);
  expect(server.requests[0]).toMatchObject({ method: "POST", path: "/x", query: { q: "a" }, body: { k: 1 } });
  await server.close();
});

test("openStreams drops to 0 when the client closes", async () => {
  const server = await startTestServer({ "GET /events": [{ status: 200, sse: [] }] });
  const client = request(`${server.url}/events`);
  await new Promise<void>((resolve) => {
    client.on("response", () => resolve());
    client.end();
  });
  expect(server.openStreams()).toBe(1);
  client.destroy();
  await expect.poll(() => server.openStreams()).toBe(0);
  await server.close();
});

test("a fixture checked through an external schema file is served", async () => {
  const server = await startTestServer({ "GET /api/v1/attempts/a1/artifacts": [{ status: 200, json: artifactListMd }] });
  expect((await fetch(`${server.url}/api/v1/attempts/a1/artifacts`)).status).toBe(200);
  await server.close();
});

test("a success body that breaks the contract is refused and fails close", async () => {
  const server = await startTestServer({ "GET /api/v1/preferences": [{ status: 200, json: { rowVersion: "one" } }] });
  expect((await fetch(`${server.url}/api/v1/preferences`)).status).toBe(500);
  await expect(server.close()).rejects.toThrow("/api/v1/preferences 200");
});
