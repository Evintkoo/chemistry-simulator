import { expect, it } from "vitest";
import { autoField, frontier, shownOf } from "./autoField.ts";

const water = [1, 2, 3, 4, 5, 6, 7].map((index) => ({ index, energy: index - 10, occupancy: (index <= 5 ? 2 : 0) as 0 | 2 }));

it("finds the highest occupied and the lowest empty orbital", () => {
  expect(frontier(water)).toEqual({ homo: 5, lumo: 6 });
  expect(frontier(water.slice(0, 5))).toEqual({ homo: 5, lumo: null });
});

it("asks for a field on a grid it chooses itself", () => {
  const nuclei = [[0, 0, 0], [0, 0, 1.4]] as [number, number, number][];
  expect(autoField("density", nuclei, water)).toMatchObject({ quantity: "density", grid: { axes: [[0.25, 0, 0], [0, 0.25, 0], [0, 0, 0.25]] } });
  expect(autoField("lumo", nuclei, water)).toMatchObject({ quantity: "orbital", orbital: 6 });
  expect(autoField("lumo", nuclei, water.slice(0, 5))).toBeNull();
});

it("says which choice a stored field is", () => {
  expect(shownOf({ quantity: "density", orbital: 1 }, water)).toBe("density");
  expect(shownOf({ quantity: "orbital", orbital: 5 }, water)).toBe("homo");
  expect(shownOf({ quantity: "orbital", orbital: 2 }, water)).toBeNull();
});

it("names the lowest empty orbital", () => {
  expect(shownOf({ quantity: "orbital", orbital: 6 }, water)).toBe("lumo");
});
