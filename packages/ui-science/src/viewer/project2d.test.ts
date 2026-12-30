import { expect, it } from "vitest";
import { project } from "./project2d.ts";

it("projects on each plane", () => {
  expect((["xy", "xz", "yz"] as const).map((p) => project([1, 2, 3], p))).toEqual([[1, 2], [1, 3], [2, 3]]);
});
