/// <reference lib="deno.ns" />
import assert from "node:assert/strict";
import { writeBsar } from "../../../tests/backend/helpers/bsar.ts";
import { readBsarHeader } from "./bsar-header.ts";

Deno.test("header of an array file", () => {
  const file = writeBsar("x", "u32", [2, 3], "1", [1, 2, 3, 4, 5, 6]);
  const length = new DataView(file.buffer).getUint32(8, true);
  const got = readBsarHeader(file);
  assert.ok(got.ok);
  assert.deepEqual(got.value, { dtype: "u32", shape: [2, 3], units: "1", payloadBytes: 24, payloadOffset: 12 + length });

  const code = (bytes: Uint8Array) => {
    const result = readBsarHeader(bytes);
    return result.ok ? "ok" : result.error.code;
  };
  assert.equal(code(file.subarray(0, 11)), "integrity");
  assert.equal(code(file.subarray(0, 12 + length - 1)), "integrity");
  const magic = file.slice();
  magic[0] = 0x58;
  assert.equal(code(magic), "integrity");
});

/** A header with the given JSON text, padded so that the payload starts at a multiple of 64. */
function prefix(json: string, version = 1, pad = true): Uint8Array {
  const text = new TextEncoder().encode(json);
  const length = pad ? Math.ceil((text.length + 12) / 64) * 64 - 12 : text.length;
  const out = new Uint8Array(12 + length).fill(32);
  out.set(new TextEncoder().encode("BSAR"));
  const view = new DataView(out.buffer);
  view.setUint16(4, version, true);
  view.setUint16(6, 0, true);
  view.setUint32(8, length, true);
  out.set(text, 12);
  return out;
}

Deno.test("each way a header can be wrong is refused by name", () => {
  const header = (change: Record<string, unknown>) =>
    JSON.stringify({ dtype: "f64", shape: [2], units: "1", payload_bytes: 16, ...change });
  const message = (bytes: Uint8Array) => {
    const got = readBsarHeader(bytes);
    return got.ok ? "ok" : got.error.message;
  };
  assert.equal(message(prefix(header({}))), "ok");
  assert.equal(message(prefix(header({}), 2)), "bsar version");
  assert.equal(message(prefix(header({}), 1, false)), "bsar header length");
  assert.equal(message(prefix("{")), "bsar header json");
  assert.equal(message(prefix("null")), "bsar dtype");
  assert.equal(message(prefix(header({ dtype: "toString" }))), "bsar dtype");
  for (const change of [{ shape: [] }, { shape: [-1] }, { shape: 2 }, { units: 1 }]) {
    assert.equal(message(prefix(header(change))), "bsar shape or units");
  }
  assert.equal(message(prefix(header({ payload_bytes: 8 }))), "bsar payload length");
  assert.equal(message(prefix(header({ shape: [2 ** 52, 4], payload_bytes: 16 }))), "bsar payload length");
});
