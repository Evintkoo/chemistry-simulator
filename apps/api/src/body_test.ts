import assert from "node:assert/strict";
import { Refusal } from "@bstudio/server-kit";
import { jsonDepth, parseJson, readLimited } from "./body.ts";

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
