// The places for large bodies, through a real server: busy answers, early refusals and aborted uploads.
import assert from "node:assert/strict";
import { startApi } from "../../../tests/backend/helpers/api.ts";
import { makeWorld } from "../../../tests/backend/helpers/world.ts";
import { Gate } from "./body.ts";
import { structures } from "./routes/structures.ts";

const MIB = 1024 * 1024;

const form = (bytes: Uint8Array<ArrayBuffer>) => {
  const data = new FormData();
  data.set("file", new File([bytes], "a.xyz"));
  data.set("options", JSON.stringify({ format: "xyz", units: "lj_reduced", cell: [10, 10, 10] }));
  return data;
};

async function until(what: () => boolean): Promise<void> {
  const end = performance.now() + 10_000;
  while (!what()) {
    assert.ok(performance.now() < end, "timed out");
    await new Promise((r) => setTimeout(r, 10));
  }
}

/** A connection that sends the head of an upload and part of its body, then nothing more. */
async function startUpload(port: number, path: string, length: number): Promise<Deno.TcpConn> {
  const conn = await Deno.connect({ hostname: "127.0.0.1", port });
  await conn.write(new TextEncoder().encode(
    `POST ${path} HTTP/1.1\r\nHost: localhost:${port}\r\nOrigin: http://localhost:${port}\r\n` +
      `Content-Type: multipart/form-data; boundary=b\r\nContent-Length: ${length}\r\n\r\n--b\r\n`,
  ));
  return conn;
}

Deno.test("large uploads take turns, and an aborted upload frees its place", async () => {
  const world = await makeWorld(import.meta.url);
  const gate = new Gate(1, 200, 5);
  const api = startApi(world, [structures], { large: gate });
  try {
    const [{ id }] = await world.sql<{ id: string }[]>`
      insert into app.projects (edition, name) values ('materials', 'u') returning id`;
    const path = `/api/v1/projects/${id}/imports`;
    const upload = (bytes: Uint8Array<ArrayBuffer>) => api.request(path, { method: "POST", body: form(bytes) });
    const large = new Uint8Array(2 * MIB).fill(10);

    const stuck = await startUpload(api.port, path, 3 * MIB);
    await until(() => gate.free === 0);
    const busy = await upload(large);
    assert.equal(busy.status, 429);
    assert.equal(busy.headers.get("retry-after"), "5");
    const problem = await busy.json();
    assert.equal(problem.code, "queue_full");
    assert.equal(problem.issues[0].code, "upload_busy");

    // A small request needs no place.
    const small = await upload(new TextEncoder().encode("2\nc\nA 1 1 1\nA 3 1 1\n"));
    assert.equal(small.status, 200);
    await small.body?.cancel();

    // Refused by its length: nothing of the body is sent, and no place is needed.
    const huge = await startUpload(api.port, path, 65 * MIB);
    const answer = new Uint8Array(4096);
    const read = await huge.read(answer);
    assert.match(new TextDecoder().decode(answer.subarray(0, read!)), /^HTTP\/1\.1 413 /);
    assert.equal(gate.free, 0); // still the stuck upload's
    huge.close();

    stuck.close();
    await until(() => gate.free === 1);
    const after = await upload(large);
    assert.equal(after.status, 422);
    await after.body?.cancel();
    assert.equal(gate.free, 1);
  } finally {
    await api.stop();
    await world.close();
  }
});

// The attack of tests/release/hostile.spec.ts, smaller: every reply arrives and is a refusal.
Deno.test("many large uploads at once are all answered", async () => {
  const world = await makeWorld(import.meta.url);
  const gate = new Gate(1, 100, 5);
  const api = startApi(world, [structures], { large: gate });
  try {
    const [{ id }] = await world.sql<{ id: string }[]>`
      insert into app.projects (edition, name) values ('materials', 'u') returning id`;
    const bytes = new Uint8Array(16 * MIB).fill(10);
    const replies = await Promise.all(
      Array.from({ length: 16 }, () => api.request(`/api/v1/projects/${id}/imports`, { method: "POST", body: form(bytes) })),
    );
    for (const reply of replies) {
      assert.ok([422, 429].includes(reply.status), `${reply.status}`);
      await reply.body?.cancel();
    }
    assert.ok(replies.some((r) => r.status === 422));
    assert.equal(gate.free, 1);
  } finally {
    await api.stop();
    await world.close();
  }
});
