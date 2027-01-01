import { describe, expect, it } from "vitest";
import type { Mesh } from "../../../contracts/src/props.ts";
import { type Grid, isosurface, signedLobes } from "./marchingTetrahedra.ts";
import { cube, gaussian, sample } from "./testdata/grid.ts";

type Vec = [number, number, number];
const ISO = Math.exp(-1);

const triples = (a: Float32Array | Uint32Array) => Array.from({ length: a.length / 3 }, (_, i) => Array.from(a.subarray(3 * i, 3 * i + 3)) as Vec);
const vertices = (m: Mesh) => triples(m.positions);
const sub = (a: Vec, b: Vec): Vec => [a[0] - b[0], a[1] - b[1], a[2] - b[2]];
const cross = (a: Vec, b: Vec): Vec => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]];
const dot = (a: Vec, b: Vec) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
const corners = (m: Mesh) => {
  const v = vertices(m);
  return triples(m.indices).map(([i, j, k]) => [v[i]!, v[j]!, v[k]!] as const);
};
const area = (m: Mesh) => corners(m).reduce((s, [a, b, c]) => s + Math.hypot(...cross(sub(b, a), sub(c, a))) / 2, 0);
const signedVolume = (m: Mesh) => corners(m).reduce((s, [a, b, c]) => s + dot(a, cross(b, c)) / 6, 0);
function edgeUseCounts(m: Mesh): number[] {
  const uses = new Map<string, number>();
  for (const [i, j, k] of triples(m.indices)) {
    for (const [a, b] of [[i, j], [j, k], [k, i]] as const) {
      const key = `${Math.min(a, b)}-${Math.max(a, b)}`;
      uses.set(key, (uses.get(key) ?? 0) + 1);
    }
  }
  return [...uses.values()];
}
function mesh(field: Float64Array, grid: Grid, iso = ISO): Mesh {
  const result = isosurface(field, grid, iso);
  if (!result.ok) throw new Error(result.error);
  return result.value;
}

const grid = cube(48);
const sphere = mesh(sample(grid, gaussian), grid);
const expectOutward = (m: Mesh) => {
  const normals = triples(m.normals);
  const points = vertices(m);
  expect(normals.every((n) => Math.abs(Math.hypot(...n) - 1) < 1e-6)).toBe(true);
  expect(normals.every((n, i) => dot(n, points[i]!) > 0)).toBe(true);
};

describe("isosurface of a sphere", () => {
  it("is accurate and closed", () => {
    const h = 4 / 47;
    // Linear interpolation of exp(-r^2) at r=1: |Hessian|/|gradient| = 1, edge <= sqrt(3)h.
    const bound = (3 * h * h) / (8 * (1 - Math.sqrt(3) * h));
    expect(vertices(sphere).length).toBeGreaterThan(1000);
    expect(Math.max(...vertices(sphere).map((v) => Math.abs(Math.hypot(...v) - 1)))).toBeLessThanOrEqual(bound);
    expect(Math.abs(area(sphere) / (4 * Math.PI) - 1)).toBeLessThan(0.01);
    expect(Math.abs(signedVolume(sphere) / ((4 * Math.PI) / 3) - 1)).toBeLessThan(0.01);
    expect(edgeUseCounts(sphere).every((c) => c === 2)).toBe(true);
    expectOutward(sphere);
  });

  it("stays outward on left-handed axes", () => {
    const h = 4 / 47;
    const mirrored: Grid = { ...grid, origin: [2, -2, -2], axes: [[-h, 0, 0], [0, h, 0], [0, 0, h]] };
    const m = mesh(sample(mirrored, gaussian), mirrored);
    expect(signedVolume(m)).toBeGreaterThan(0);
    expectOutward(m);
  });

  it("keeps the volume on skewed axes", () => {
    const h = 4 / 47;
    const skewed: Grid = { origin: [-2.6, -2, -2], axes: [[h, 0, 0], [0.3 * h, h, 0], [0, 0, h]], shape: [48, 48, 48] };
    const m = mesh(sample(skewed, gaussian), skewed);
    expect(Math.abs(signedVolume(m) / ((4 * Math.PI) / 3) - 1)).toBeLessThan(0.01);
  });
});

it("places an off-centre ellipsoid on an uneven grid", () => {
  const g: Grid = { origin: [-0.9, -1.2, -0.9], axes: [[0.15, 0, 0], [0, 0.09, 0], [0, 0, 0.09]], shape: [17, 23, 31] };
  const m = mesh(sample(g, (x, y, z) => Math.exp(-(((x - 0.3) / 0.8) ** 2 + ((y + 0.2) / 0.6) ** 2 + (z - 0.5) ** 2))), g);
  const bounds = [[-0.5, 1.1, 0.15], [-0.8, 0.4, 0.09], [-0.5, 1.5, 0.09]] as const;
  bounds.forEach(([low, high, step], d) => {
    const values = vertices(m).map((v) => v[d]!);
    expect(Math.abs(Math.min(...values) - low)).toBeLessThanOrEqual(step);
    expect(Math.abs(Math.max(...values) - high)).toBeLessThanOrEqual(step);
  });
});

it("separates the two phases of an odd field", () => {
  const g = cube(32);
  const result = signedLobes(sample(g, (x, y, z) => x * gaussian(x, y, z)), g, 0.1);
  if (!result.ok) throw new Error(result.error);
  const { positive, negative } = result.value;
  expect(vertices(positive).every((v) => v[0] > 0)).toBe(true);
  expect(vertices(negative).every((v) => v[0] < 0)).toBe(true);
  // The field is odd under r -> -r and so is the cell split, so the lobes are point mirror images.
  const sorted = (points: Vec[]) => points.map((v) => v.map((c) => Math.round(c * 1e4) / 1e4)).map(String).sort();
  expect(sorted(vertices(negative))).toEqual(sorted(vertices(positive).map((v) => v.map((c) => -c) as Vec)));
});

it("refuses bad input and too many triangles", () => {
  const g = cube(8);
  const field = sample(g, gaussian);
  const triangles = mesh(field, g).indices.length / 3;
  expect(isosurface(field, g, ISO, triangles).ok).toBe(true);
  expect(isosurface(field, g, ISO, triangles - 1)).toEqual({ ok: false, error: "too_large" });
  expect(mesh(field, g, 2).indices.length).toBe(0);
  expect(isosurface(field.map((v, i) => (i === 5 ? Number.NaN : v)), g, ISO)).toEqual({ ok: false, error: "non_finite" });
  expect(isosurface(field.subarray(1), g, ISO)).toEqual({ ok: false, error: "shape" });
});

it("refuses either lobe that has more triangles than allowed", () => {
  const inside = new Float64Array(27);
  inside[13] = 1;
  const grid = cube(3);
  expect(signedLobes(inside, grid, 0.5, 1)).toEqual(isosurface(inside, grid, 0.5, 1));
  expect(signedLobes(inside.map((v) => -v), grid, 0.5, 1)).toEqual(isosurface(inside, grid, 0.5, 1));
  expect(signedLobes(inside, grid, 0.5, 1).ok).toBe(false);
  // Values at the level itself give triangles without area, whose corners have no direction.
  const flat = isosurface(inside, grid, 1);
  expect(flat.ok && flat.value.normals.every(Number.isFinite)).toBe(true);
});
