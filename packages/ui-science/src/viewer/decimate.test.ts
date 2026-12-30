import { expect, it } from "vitest";
import { decimate } from "./decimate.ts";

it("is deterministic and keeps the selection", () => {
  const s = decimate(40000, 10000, new Set([39999]));
  expect(s.length).toBe(10000);
  expect(s).toContain(39999);
  expect(new Set(s).size).toBe(10000);
  expect(decimate(40000, 10000, new Set([39999]))).toEqual(s);
});

it("keeps everything within the budget", () => {
  expect(decimate(3, 10, new Set())).toEqual(Uint32Array.of(0, 1, 2));
});
