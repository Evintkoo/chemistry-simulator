import { expect, it } from "vitest";
import { buildRegistry } from "./editionRegistry.ts";
import { moduleWith } from "./testModules.ts";

const materials = moduleWith();
const quantum = moduleWith({ edition: "quantum" });

it("registers a module under its directory", () => {
  expect(buildRegistry({ "../editions/materials/index.ts": { default: materials } }).get("materials")).toBe(materials);
});

it("refuses a bad module and names the path", () => {
  expect(() => buildRegistry({ "../editions/materials/index.ts": {} })).toThrow(/materials/);
  expect(() => buildRegistry({ "../editions/materials/index.ts": { default: quantum } })).toThrow(/materials/);
  expect(() => buildRegistry({ "../editions/physics/index.ts": { default: materials } })).toThrow(/physics/);
});
