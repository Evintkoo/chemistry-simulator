import { expect, it } from "vitest";
import { canCompare, toggleRun } from "./viewModels.ts";

const ids = (n: number) => Array.from({ length: n }, (_, i) => `r${i}`);

it("adds, removes and stops at 16", () => {
  expect(toggleRun(["a"], "b")).toEqual(["a", "b"]);
  expect(toggleRun(["a", "b"], "a")).toEqual(["b"]);
  expect(toggleRun(ids(16), "x")).toEqual(ids(16));
});

it("compares 2 to 16 runs", () => {
  expect([1, 2, 16, 17].map((n) => canCompare(ids(n)))).toEqual([false, true, true, false]);
});
