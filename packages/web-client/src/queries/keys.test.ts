import { expect, it } from "vitest";
import { keys } from "./keys.ts";

it("keys include edition and revision", () => {
  expect(keys.all()).toEqual(["app"]);
  expect(keys.item("materials", "project", "p", 3)).toEqual(["app", "materials", "project", "p", 3]);
});
