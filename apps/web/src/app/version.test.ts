import { expect, it } from "vitest";
import { isOutdated } from "./version.ts";

it("is outdated only when the server names another version", () => {
  expect(isOutdated("a1", "b2")).toBe(true);
  expect(isOutdated("a1", "a1")).toBe(false);
  expect(isOutdated("a1", null)).toBe(false);
});
