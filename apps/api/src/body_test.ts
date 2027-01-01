import assert from "node:assert/strict";
import { Refusal } from "@bstudio/server-kit";
import { Busy, check, Gate, jsonBody, jsonDepth, multipartParts, parseJson, readLimited, release } from "./body.ts";

Deno.test("depth counts arrays and objects, not brackets inside strings", () => {
  assert.equal(jsonDepth("1"), 0);
  assert.equal(jsonDepth('{"a":[1,{}]}'), 3);
  assert.equal(jsonDepth('{"a":"[[[[\\"{{"}'), 1);
  assert.deepEqual(parseJson("[".repeat(32) + "]".repeat(32)) !== undefined, true);
  assert.throws(() => parseJson("[".repeat(33) + "]".repeat(33)), (e: Refusal) => e.error.code === "validation");
  assert.throws(() => parseJson("{"), (e: Refusal) => e.error.code === "validation");
});

Deno.test("a body is read to its limit and no further", async () => {
  const request = (size: number) => new Request("http://localhost/", { method: "POST", body: new Uint8Array(size) });
  assert.equal((await readLimited(request(10), 10)).length, 10);
  await assert.rejects(readLimited(request(11), 10), (e: Refusal) => e.error.code === "payload_too_large");
});

const text = (bytes: Uint8Array) => new TextDecoder().decode(bytes);

Deno.test("a declared length above the limit is refused without reading", async () => {
  let pulled = 0;
  const body = new ReadableStream<Uint8Array>({
    pull(controller) {
      pulled++;
      controller.enqueue(new Uint8Array(1));
    },
  }, { highWaterMark: 0 });
  const request = new Request("http://localhost/", { method: "POST", headers: { "content-length": "11" }, body });
  await assert.rejects(readLimited(request, 10), (e: Refusal) => e.error.code === "payload_too_large");
  assert.equal(pulled, 0);
});

Deno.test("without a length the read stops at the limit; a stalled body is given up", async () => {
  let pulled = 0;
  const endless = new ReadableStream<Uint8Array>({
    pull(controller) {
      pulled++;
      controller.enqueue(new Uint8Array(4));
    },
  }, { highWaterMark: 0 });
  const post = (body: ReadableStream<Uint8Array>) => new Request("http://localhost/", { method: "POST", body });
  await assert.rejects(readLimited(post(endless), 10), (e: Refusal) => e.error.code === "payload_too_large");
  assert.equal(pulled, 3);
  // A stall is not the request's fault as far as the server can tell: the client is told to come back.
  await assert.rejects(readLimited(post(new ReadableStream()), 10, 20), (e: Busy) =>
    e.error.code === "queue_full" && e.error.issues![0].code === "upload_stalled" && e.retryAfterS > 0);
});

Deno.test("time in which the server itself is busy does not count against the client", async () => {
  // The client's next chunk is there only after the server has been blocked for longer than the idle limit.
  const slow = new ReadableStream<Uint8Array>({
    start(controller) {
      controller.enqueue(new Uint8Array(1));
      setTimeout(() => {
        const until = performance.now() + 400;
        while (performance.now() < until) { /* another request's work */ }
        setTimeout(() => {
          controller.enqueue(new Uint8Array(1));
          controller.close();
        }, 0);
      }, 10);
    },
  });
  const request = new Request("http://localhost/", { method: "POST", body: slow });
  assert.equal((await readLimited(request, 10, 150)).length, 2);
});

Deno.test("multipart parts are views of the body with their exact bytes", async () => {
  const form = new FormData();
  const content = new Uint8Array([13, 10, 45, 45, 0, 255, 13, 10]);
  form.set("file", new File([content], "a b.xyz"));
  form.set("options", '{"x":"\u00e9"}');
  const request = new Response(form);
  const type = request.headers.get("content-type")!;
  const body = new Uint8Array(await request.arrayBuffer());
  const parts = multipartParts(body, type);
  assert.deepEqual([...parts.get("file")!.bytes], [...content]);
  assert.equal(parts.get("file")!.bytes.buffer, body.buffer);
  assert.equal(parts.get("file")!.filename, "a b.xyz");
  assert.equal(text(parts.get("options")!.bytes), '{"x":"\u00e9"}');
  assert.equal(parts.get("options")!.filename, null);

  const refused = (bytes: Uint8Array<ArrayBuffer>, contentType = type) =>
    assert.throws(() => multipartParts(bytes, contentType), (e: Refusal) => e.error.code === "validation");
  refused(body, "application/json");
  refused(body.slice(0, body.length - 10));
  refused(new TextEncoder().encode("nothing here"));
  const many = Array.from({ length: 1000 }, (_, i) => `--b\r\nContent-Disposition: form-data; name="p${i}"\r\n\r\nx\r\n`);
  refused(new TextEncoder().encode(many.join("") + "--b--\r\n"), "multipart/form-data; boundary=b");
  // A part that does not say what it is, and one that never ends.
  refused(new TextEncoder().encode("--b\r\nContent-Type: text/plain\r\n\r\nx\r\n--b--\r\n"), "multipart/form-data; boundary=b");
});

Deno.test("a gate lets one in, keeps the others briefly, then answers busy", async () => {
  const gate = new Gate(1, 50, 5);
  const first = await gate.acquire();
  await assert.rejects(gate.acquire(), (e: Busy) => e.error.code === "queue_full" && e.retryAfterS === 5);
  const second = gate.acquire();
  first();
  first(); // giving a place back twice frees it once
  const done = await second;
  assert.equal(gate.free, 0);
  done();
  assert.equal(gate.free, 1);
});

Deno.test("one who gave up waiting is not handed the place later", async () => {
  const gate = new Gate(1, 200, 5);
  const first = await gate.acquire();
  const gaveUp = assert.rejects(gate.acquire(), Busy);
  await new Promise((r) => setTimeout(r, 150));
  const next = gate.acquire(); // still within its own wait when the first one leaves the line
  await gaveUp;
  first();
  (await next)();
  assert.equal(gate.free, 1);
});

Deno.test("no body is empty, a broken one is refused, a released buffer is freed", async () => {
  assert.equal((await readLimited(new Request("http://localhost/"), 10)).length, 0);
  const broken = new ReadableStream<Uint8Array>({
    pull(controller) {
      controller.error(new Error("connection reset"));
    },
  });
  const request = new Request("http://localhost/", { method: "POST", body: broken });
  await assert.rejects(readLimited(request, 10), (e: Refusal) => e.error.message === "the request body ended early");
  const bytes = new Uint8Array(8);
  release(bytes);
  assert.equal(bytes.byteLength, 0);
});

const valid = new URL("../../../packages/contracts/fixtures/valid/update-preferences/request.json", import.meta.url);

Deno.test("a JSON body is read, parsed and checked against its contract", async () => {
  const context = (body: string) => ({ req: { raw: new Request("http://localhost/", { method: "POST", body }) } }) as never;
  const good = await Deno.readTextFile(valid);
  assert.deepEqual(await jsonBody(context(good), "update-preferences"), JSON.parse(good));
  assert.deepEqual(check("update-preferences", JSON.parse(good)), JSON.parse(good));
  await assert.rejects(
    jsonBody(context('{"nonsense":1}'), "update-preferences"),
    (e: Refusal) => e.error.code === "validation" && e.error.issues!.length > 0,
  );
});
