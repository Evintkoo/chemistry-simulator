import { expect, it } from "vitest";
import { bondGeometry, ribbonGeometry, sphereGeometry } from "./geometry.ts";

const column = (g: ReturnType<typeof ribbonGeometry>, axis: 0 | 1 | 2) => {
  const p = g.getAttribute("position");
  return Array.from({ length: p.count }, (_, i) => p.array[3 * i + axis]!);
};

it("gives each atom one quad with its own numbers, out in the open and unmarked", () => {
  const g = sphereGeometry(3, {
    positions: new Float32Array(9), colors: new Float32Array(9), radius: Float32Array.of(1, 2, 3), material: new Float32Array(6),
  });
  expect(g.instanceCount).toBe(3);
  expect(g.getIndex()!.count).toBe(6);
  expect(Object.fromEntries(["iPosition", "iColor", "iRadius", "iMaterial", "iMark", "iOpen", "iMotion"].map((n) => [n, g.getAttribute(n).array.length])))
    .toEqual({ iPosition: 9, iColor: 9, iRadius: 3, iMaterial: 6, iMark: 3, iOpen: 12, iMotion: 9 });
  expect(Array.from(g.getAttribute("iOpen").array.slice(0, 4))).toEqual([0, 0, 0, 1]);
  g.dispose();
});

it("turns a bond from a tube of radius one that runs from 0 to 1", () => {
  const g = bondGeometry(2, { iStart: [new Float32Array(6), 3] });
  expect(g.instanceCount).toBe(2);
  expect([Math.min(...column(g, 1)), Math.max(...column(g, 1))]).toEqual([0, 1]);
  column(g, 0).forEach((x, i) => expect(Math.hypot(x, column(g, 2)[i]!)).toBeCloseTo(1, 6));
  g.dispose();
});

it("makes a ribbon from a quad with sides -1 and 1 and ends 0 and 1", () => {
  const g = ribbonGeometry(5);
  expect(g.instanceCount).toBe(5);
  expect([...new Set(column(g, 0))].sort()).toEqual([-1, 1]);
  expect([...new Set(column(g, 1))].sort()).toEqual([0, 1]);
  expect(g.getAttribute("iAlpha").array).toHaveLength(10);
  g.dispose();
});
