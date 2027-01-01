import { mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterAll, describe, expect, it } from "vitest";
import { type ArtifactInfo, MAX_ARTIFACT_CHUNK_BYTES as API_CHUNK_BYTES } from "../../../contracts/src/api.ts";
import { httpRowSource, interpretRowResponse, MAX_ARTIFACT_CHUNK_BYTES, planRows, readRows, rowBytes, type RowSource } from "./rows.ts";
import { artifact, counting } from "./testdata/artifact.ts";

const dir = mkdtempSync(join(tmpdir(), "bsar-"));
afterAll(() => rmSync(dir, { recursive: true }));

/** Serves rows from real bytes on disk and records each request. */
function disk(name: string, bytes: Uint8Array, a: ArtifactInfo) {
  const path = join(dir, name);
  writeFileSync(path, bytes);
  const requests: [number, number][] = [];
  const row = rowBytes(a);
  if (!row.ok) throw new Error("shape");
  const source: RowSource = async (offset, count) => {
    requests.push([offset, count]);
    return { ok: true, value: new Uint8Array(readFileSync(path).subarray(offset * row.value, (offset + count) * row.value)) };
  };
  return { source, requests };
}

const range = (from: number, to: number) => Array.from({ length: to - from }, (_, i) => from + i);
const read = async (src: RowSource, a: ArtifactInfo, offset: number, count: number) => {
  const result = await readRows(src, a, offset, count);
  return result.ok ? Array.from(result.value) : result.error;
};
const of = (dtype: "f64" | "f32" | "u32" | "i32", shape: number[]) => artifact({ dtype, shape });

describe("rows", () => {
  it("reads one frame with one row request", async () => {
    const a = artifact();
    const { source, requests } = disk("frames", counting(36), a);
    expect(rowBytes(a)).toEqual({ ok: true, value: 72 });
    expect(await read(source, a, 2, 1)).toEqual(range(18, 27));
    expect(requests).toEqual([[2, 1]]);
    for (let frame = 0; frame < 4; frame += 1) expect(await read(source, a, frame, 1)).toEqual(range(frame * 9, frame * 9 + 9));
    expect(await read(source, a, 4, 1)).toBe("range");
  });

  it("uses the API's chunk limit", () => {
    expect(MAX_ARTIFACT_CHUNK_BYTES).toBe(API_CHUNK_BYTES);
  });

  it("plans windows that cover each row once", () => {
    const plan = planRows(of("f64", [2_000_000, 3]), 0, 2_000_000);
    if (!plan.ok) throw new Error(plan.error);
    expect(plan.value).toHaveLength(6);
    let next = 0;
    for (const w of plan.value) {
      expect(w.offset).toBe(next);
      expect(w.count * 24).toBeLessThanOrEqual(8_388_608);
      next += w.count;
    }
    expect(next).toBe(2_000_000);
  });

  it("joins windows at their boundary", async () => {
    const a = of("f64", [400_000, 3]);
    const { source } = disk("big", counting(1_200_000), a);
    const result = await readRows(source, a, 0, 400_000);
    if (!result.ok) throw new Error(result.error);
    expect([result.value[1048574], result.value[1048575], result.value[1199999]]).toEqual([1048574, 1048575, 1199999]);
  });

  it("caps a read at 256 MiB", () => {
    expect(planRows(of("f64", [11_184_810, 3]), 0, 11_184_810).ok).toBe(true);
    expect(planRows(of("f64", [11_184_811, 3]), 0, 11_184_811)).toEqual({ ok: false, error: "range" });
  });

  it.each([
    ["rank 0", artifact({ shape: [] })],
    ["rank 5", artifact({ shape: [1, 1, 1, 1, 1] })],
    ["no dtype", artifact({ dtype: null })],
    ["no shape", artifact({ shape: null })],
    ["over 2^53", artifact({ shape: [2 ** 30, 2 ** 30] })],
  ])("refuses a bad shape: %s", (_, a) => {
    expect(rowBytes(a)).toEqual({ ok: false, error: "shape" });
    expect(planRows(a, 0, 1)).toEqual({ ok: false, error: "shape" });
  });

  it("refuses a range outside the array", () => {
    expect(planRows(artifact(), -1, 1)).toEqual({ ok: false, error: "range" });
    expect(planRows(artifact(), 3, 2)).toEqual({ ok: false, error: "range" });
  });

  it("returns nothing when the source is 8 bytes short", async () => {
    const short: RowSource = async () => ({ ok: true, value: new Uint8Array(64) });
    expect(await read(short, artifact(), 0, 1)).toBe("length");
  });

  it.each([
    ["f32", new Float32Array([1.5, -2])],
    ["u32", new Uint32Array([0, 0xffffffff])],
    ["i32", new Int32Array([-1, 7])],
  ] as const)("reads %s values", async (dtype, values) => {
    const source: RowSource = async () => ({ ok: true, value: new Uint8Array(values.buffer) });
    const result = await readRows(source, of(dtype, [2]), 0, 2);
    expect(result).toEqual({ ok: true, value: values });
  });

  it("reads from an unaligned subarray", async () => {
    const shifted = new Uint8Array(17);
    shifted.set(counting(2), 1);
    const source: RowSource = async () => ({ ok: true, value: shifted.subarray(1) });
    expect(await read(source, of("f64", [2]), 0, 2)).toEqual([0, 1]);
  });

  it("checks the headers and tells integrity from other failures", () => {
    const answer = (status: number, headers: Record<string, string>, body = new Uint8Array(8)) =>
      interpretRowResponse(artifact(), 0, { status, headers: new Headers(headers), body });
    const good = { "X-Bsim-Dtype": "f64", "X-Bsim-Offset": "0" };
    expect(answer(200, good).ok).toBe(true);
    expect(answer(200, { ...good, "X-Bsim-Dtype": "f32" })).toEqual({ ok: false, error: "header" });
    expect(answer(200, { ...good, "X-Bsim-Offset": "1" })).toEqual({ ok: false, error: "header" });
    const problem = new TextEncoder().encode('{"code":"integrity"}');
    expect(answer(500, {}, problem)).toEqual({ ok: false, error: "integrity" });
    expect(answer(500, {}, new TextEncoder().encode("{}"))).toEqual({ ok: false, error: "http" });
  });
});

it("plans a read of rows that hold nothing, and reads without an abort signal", async () => {
  expect(planRows(of("f64", [3, 0]), 0, 3)).toEqual({ ok: true, value: [{ offset: 0, count: 3 }] });
  expect(planRows(of("f64", [3, 0]), 0, 0)).toEqual({ ok: true, value: [] });
  expect(rowBytes(of("f64", [-1]))).toEqual({ ok: false, error: "shape" });
  const a = of("f64", [1]);
  const source = httpRowSource("http://127.0.0.1:1", a, fetch);
  expect(await source(0, 1)).toEqual({ ok: false, error: "http" });
});
