import * as fc from "fast-check";
import { describe, expect, it } from "vitest";
import { frozen } from "../../../app/testModules.ts";
import { minImage, roundTiesEven, type Vec3 } from "./geometry.ts";

const vec = (x: number, y: number, z: number): Vec3 => frozen({ x, y, z });
const origin = vec(0, 0, 0);
const cube = vec(10, 10, 10);

describe("periodic geometry", () => {
  it("rounds ties to even", () => {
    expect([0.5, 1.5, 2.5, -0.5, -1.5, -2.5, 0.6, -0.6].map((x) => roundTiesEven(x) + 0)).toEqual([0, 2, 2, 0, -2, -2, 1, -1]);
  });

  it("takes the minimum image with the tie rule", () => {
    expect(minImage(origin, vec(5, 0, 0), cube).x).toBe(5);
    expect(minImage(origin, vec(-5, 0, 0), cube).x).toBe(-5);
    expect(minImage(origin, vec(6, 0, 0), cube).x).toBe(-4);
    expect(minImage(origin, vec(6, 12, 21), vec(10, 20, 40))).toEqual({ x: -4, y: -8, z: -19 });
  });

  it("is antisymmetric", () => {
    const coordinate = fc.double({ min: -100, max: 100, noNaN: true });
    const point = fc.record({ x: coordinate, y: coordinate, z: coordinate });
    fc.assert(fc.property(point, point, (a, b) => {
      const ab = minImage(frozen(a), frozen(b), cube);
      const ba = minImage(b, a, cube);
      expect([ab.x + ba.x, ab.y + ba.y, ab.z + ba.z].map((s) => s + 0)).toEqual([0, 0, 0]);
    }));
  });
});
