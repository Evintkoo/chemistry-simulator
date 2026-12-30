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
