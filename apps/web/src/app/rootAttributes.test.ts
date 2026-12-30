import { expect, it } from "vitest";
import { rootAttributes } from "./rootAttributes.ts";

it("takes the edition from the path and leaves the system theme unset", () => {
  expect(rootAttributes("/materials/jobs", "system")).toEqual({ edition: "materials", theme: null });
  expect(rootAttributes("/quantum/reference", "dark")).toEqual({ edition: "quantum", theme: "dark" });
  expect(rootAttributes("/", null)).toEqual({ edition: null, theme: null });
});
