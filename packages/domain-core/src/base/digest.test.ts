import { createHash, randomBytes } from "node:crypto";
import { expect, test } from "vitest";
import { fingerprint, sha256Hex } from "./digest.ts";

const reference = (data: Uint8Array | string): string => createHash("sha256").update(data).digest("hex");

test("sha256Hex equals node:crypto", async () => {
  expect(await sha256Hex(new Uint8Array())).toBe(reference(new Uint8Array()));
  const arrays = Array.from({ length: 200 }, (_, i) => new Uint8Array(randomBytes(i + 1)));
  expect(arrays).toHaveLength(200);
  for (const data of arrays) expect(await sha256Hex(data)).toBe(reference(data));
});

test("sha256Hex reads strings as UTF-8 and honours byteOffset", async () => {
  expect(await sha256Hex("é€")).toBe(reference(Buffer.from([0xc3, 0xa9, 0xe2, 0x82, 0xac])));
  expect(await sha256Hex(new Uint8Array([9, 1, 2]).subarray(1))).toBe(reference(new Uint8Array([1, 2])));
});

test('fingerprint("abc") == "ba7816bf8f01"', async () => {
  expect(await fingerprint("abc")).toBe("ba7816bf8f01");
});
