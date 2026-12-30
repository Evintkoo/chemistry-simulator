import { expect, test } from "vitest";
import { decodeBsar } from "./bsar.ts";

// Builds a file the way C3 words it, independently of the decoder.
function file(header: Record<string, unknown>, payload: number[], pad = 0): Uint8Array {
  const json = new TextEncoder().encode(JSON.stringify(header));
  const offset = Math.ceil((12 + json.length) / 64) * 64 + pad;
  const bytes = new Uint8Array(offset + payload.length).fill(0x20);
  bytes.set([0x42, 0x53, 0x41, 0x52, 1, 0, 0, 0], 0);
  new DataView(bytes.buffer).setUint32(8, offset - 12, true);
  bytes.set(json, 12);
  bytes.set(payload, offset);
  return bytes;
}

const header = (dtype: string, shape: number[], payload_bytes: number) => ({ name: "a", dtype, shape, units: "u", payload_bytes });
// i32 -7 and i32 1, little-endian.
const good = (): Uint8Array => file(header("i32", [2], 8), [0xf9, 0xff, 0xff, 0xff, 1, 0, 0, 0]);
const changed = (at: number, value: number): Uint8Array => {
  const bytes = good();
  bytes[at] = value;
  return bytes;
};
const code = (bytes: Uint8Array): string => {
  const result = decodeBsar(bytes);
  return result.ok ? "ok" : result.error.code;
};

test("decodes_each_dtype", () => {
  const cases: [string, number[], number[]][] = [
    ["i32", [0xf9, 0xff, 0xff, 0xff], [-7]],
    ["u32", [0x00, 0x5e, 0xd0, 0xb2], [3000000000]],
    ["f32", [0x00, 0x00, 0xc0, 0x3f], [1.5]],
    ["f64", [0, 0, 0, 0, 0, 0, 0x04, 0xc0], [-2.5]],
  ];
  const types = { i32: Int32Array, u32: Uint32Array, f32: Float32Array, f64: Float64Array };
  expect(cases).toHaveLength(4);
  for (const [dtype, payload, values] of cases) {
    const result = decodeBsar(file(header(dtype, [1, 1], payload.length), payload));
    if (!result.ok) throw new Error(result.error.message);
    expect(result.value.header).toEqual(header(dtype, [1, 1], payload.length));
    expect(result.value.data).toBeInstanceOf(types[dtype as keyof typeof types]);
    expect(Array.from(result.value.data)).toEqual(values);
  }
});

test("decodes_from_unaligned_subarray", () => {
  const bytes = good();
  const shifted = new Uint8Array(bytes.length + 1);
  shifted.set(bytes, 1);
  const result = decodeBsar(shifted.subarray(1));
  expect(result.ok && Array.from(result.value.data)).toEqual([-7, 1]);
});

test("decodeBsar rejects bad magic, version, truncated and unaligned payload", () => {
  expect(code(good())).toBe("ok");
  expect(code(changed(0, 0x58))).toBe("integrity");
  expect(code(changed(4, 2))).toBe("integrity");
  expect(code(changed(6, 1))).toBe("integrity");
  expect(code(good().subarray(0, good().length - 1))).toBe("integrity");
  expect(code(good().subarray(0, 11))).toBe("integrity");
  expect(code(good().subarray(0, 20))).toBe("integrity");
  expect(code(new Uint8Array([...good(), 0]))).toBe("integrity");
  expect(code(file(header("i32", [2], 8), [0, 0, 0, 0, 0, 0, 0, 0], 8))).toBe("integrity");
});

test("shape_payload_mismatch_is_integrity", () => {
  expect(code(file(header("i32", [3], 8), [0, 0, 0, 0, 0, 0, 0, 0]))).toBe("integrity");
});

test("bad header is integrity", () => {
  const payload = [0, 0, 0, 0];
  expect(code(file(header("i32", [1], 4), payload))).toBe("ok");
  expect(code(file(header("i64", [1], 4), payload))).toBe("integrity");
  expect(code(file(header("i32", [], 4), payload))).toBe("integrity");
  expect(code(file(header("i32", [-1], 4), payload))).toBe("integrity");
  expect(code(file({ ...header("i32", [1], 4), extra: 1 }, payload))).toBe("integrity");
  expect(code(file({ ...header("i32", [1], 4), name: 1 }, payload))).toBe("integrity");
  expect(code(changed(12, 0x21))).toBe("integrity");
});
