import { describe, expect, it } from "vitest";
import { atomsFrame, atomsHeader, liveFrame } from "../testdata/liveFrame.ts";
import { decodeLive } from "./decodeLive.ts";

describe("decodeLive", () => {
  it("reads the header and the arrays", () => {
    const shifted = new Uint8Array(atomsFrame(3).length + 1);
    shifted.set(atomsFrame(3), 1);
    const result = decodeLive(shifted.subarray(1));
    if (!result.ok) throw new Error(result.error);
    expect(result.value.header).toEqual(atomsHeader(3));
    expect(Array.from(result.value.arrays.positions!)).toEqual([0, 0, 0, 1, 1, 1]);
    expect(Array.from(result.value.arrays.scalar!)).toEqual([0.5, 1.5]);
  });

  const patched = (at: number, value: number) => {
    const bytes = atomsFrame(1);
    bytes[at] = value;
    return bytes;
  };

  it.each([
    ["magic", patched(0, 0)],
    ["version", patched(4, 2)],
    ["length", atomsFrame(1).subarray(0, 8)],
    ["length", atomsFrame(1).subarray(0, atomsFrame(1).length - 4)],
    ["length", patched(11, 1)],
    ["header", patched(12, 0)],
    ["header", liveFrame({ kind: "movie", seq: 1, step: 1, arrays: [] }, [])],
  ])("refuses a bad frame: %s", (error, bytes) => {
    expect(decodeLive(bytes)).toEqual({ ok: false, error });
  });
});

it("refuses a header without its fields and bytes left over", () => {
  expect(decodeLive(liveFrame({ kind: "atoms", seq: 1 }, []))).toEqual({ ok: false, error: "header" });
  const longer = liveFrame({ kind: "atoms", seq: 1, step: 1, arrays: [] }, [new Float32Array(1)]);
  expect(decodeLive(longer)).toEqual({ ok: false, error: "length" });
});
