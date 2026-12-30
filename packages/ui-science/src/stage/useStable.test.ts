import { expect, it } from "vitest";
import { sameData } from "./useStable.ts";

it("sees through new wrappers but not through new arrays of numbers", () => {
  const frame = { header: { seq: 1, cell: [2, 2, 2] }, arrays: { positions: new Float32Array(3) } };
  expect(sameData({ kind: "frame", frame }, { kind: "frame", frame })).toBe(true);
  expect(sameData({ kind: "trajectory", cell: [2, 2, 2] }, { kind: "trajectory", cell: [2, 2, 2] })).toBe(true);
  expect(sameData(frame, { ...frame, arrays: { positions: new Float32Array(3) } })).toBe(false);
  expect(sameData({ kind: "molecule", atoms: [1] }, { kind: "molecule", atoms: [1, 2] })).toBe(false);
  expect(sameData(null, frame)).toBe(false);
});
