import { expect, it } from "vitest";
import { applyRootAttributes, rootAttributes } from "./rootAttributes.ts";

it("takes the edition from the path and leaves the system theme unset", () => {
  expect(rootAttributes("/materials/jobs", "system")).toEqual({ edition: "materials", theme: null });
  expect(rootAttributes("/quantum/reference", "dark")).toEqual({ edition: "quantum", theme: "dark" });
  expect(rootAttributes("/", null)).toEqual({ edition: null, theme: null });
});

it("writes what is set onto the element and leaves the rest", () => {
  const root = { dataset: {} as Record<string, string> };
  applyRootAttributes(root as unknown as HTMLElement, { edition: "quantum", theme: "dark" });
  expect(root.dataset).toEqual({ edition: "quantum", theme: "dark" });
  const bare = { dataset: {} as Record<string, string> };
  applyRootAttributes(bare as unknown as HTMLElement, { edition: null, theme: null });
  expect(bare.dataset).toEqual({});
});
