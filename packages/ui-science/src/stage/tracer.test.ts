import { describe, expect, it } from "vitest";
import { MAX_PER_CELL, MAX_STEPS } from "./rtgrid.ts";
import { MAX_TRACED, packScene } from "./tracer.ts";

type V = [number, number, number];
type Packed = ReturnType<typeof packScene>;

/** Distance along the unit ray to the sphere (0 from inside it), or null. */
function meet(o: V, d: V, x: number, y: number, z: number, r: number): number | null {
  const to = [x - o[0], y - o[1], z - o[2]] as const;
  const along = to[0] * d[0] + to[1] * d[1] + to[2] * d[2];
  let h = r * r - (to[0] ** 2 + to[1] ** 2 + to[2] ** 2 - along * along);
  if (h < 0) return null;
  h = Math.sqrt(h);
  return along + h <= 0 ? null : Math.max(along - h, 0);
}

/** Every sphere, one after the other. */
function brute(p: Packed, o: V, d: V): number {
  let best = Infinity;
  for (let i = 0; i < p.spheres.length / 4; i += 1) {
    const t = meet(o, d, p.spheres[4 * i]!, p.spheres[4 * i + 1]!, p.spheres[4 * i + 2]!, p.spheres[4 * i + 3]!);
    if (t !== null && t < best) best = t;
  }
  return best;
}

/** The walk of `trace` in traceShaders.ts, step by step, over the packed data and with its limits. */
function walk(p: Packed, o: V, d: V): number {
  const { grid, spheres } = p;
  let best = Infinity;
  const inv = d.map((v) => 1 / (v === 0 ? 1e-6 : v));
  const t0 = [0, 1, 2].map((a) => (grid.origin[a]! - o[a]!) * inv[a]!);
  const t1 = [0, 1, 2].map((a) => (grid.origin[a]! + grid.dims[a]! * grid.cell - o[a]!) * inv[a]!);
  const enter = Math.max(...t0.map((v, a) => Math.min(v, t1[a]!)), 0);
  const leave = Math.min(...t0.map((v, a) => Math.max(v, t1[a]!)));
  if (leave <= enter) return best;
  const cell = [0, 1, 2].map((a) => Math.min(Math.max(Math.trunc((o[a]! + d[a]! * (enter + 1e-4) - grid.origin[a]!) / grid.cell), 0), grid.dims[a]! - 1));
  const step = inv.map(Math.sign);
  const delta = inv.map((v) => Math.abs(grid.cell * v));
  const next = [0, 1, 2].map((a) => (grid.origin[a]! + (cell[a]! + Math.max(step[a]!, 0)) * grid.cell - o[a]!) * inv[a]!);
  for (let i = 0; i < MAX_STEPS; i += 1) {
    const index = (cell[2]! * grid.dims[1] + cell[1]!) * grid.dims[0] + cell[0]!;
    const start = grid.cells[4 * index]!;
    const count = grid.cells[4 * index + 1]!;
    for (let k = 0; k < Math.min(count, MAX_PER_CELL); k += 1) {
      const id = grid.items[4 * (start + k)]!;
      const t = meet(o, d, spheres[4 * id]!, spheres[4 * id + 1]!, spheres[4 * id + 2]!, spheres[4 * id + 3]!);
      if (t !== null && t < best) best = t;
    }
    const border = Math.min(...next);
    if (best <= border || border >= leave) break;
    const a = next[0]! <= border ? 0 : next[1]! <= border ? 1 : 2;
    cell[a]! += step[a]!;
    next[a]! += delta[a]!;
    if (cell[a]! < 0 || cell[a]! >= grid.dims[a]!) break;
  }
  return best;
}

function random(seed: number) {
  let s = seed;
  return () => (s = (s * 16807) % 2147483647) / 2147483647;
}

/** `count` atoms in a box of side `side`, some of them exactly on its faces. */
function scene(rand: () => number, count: number, side: number, radius: (i: number) => number) {
  const positions = new Float32Array(3 * count);
  for (let i = 0; i < 3 * count; i += 1) positions[i] = rand() * side;
  for (let i = 0; i < count; i += 7) positions[3 * i + (i % 3)] = i % 2 === 0 ? 0 : side;
  return packScene({
    positions, radius: Float32Array.from({ length: count }, (_, i) => radius(i)), albedo: new Float32Array(3 * count), open: null,
  });
}

function expectSameHits(rand: () => number, p: Packed, side: number, rays: number) {
  let hits = 0;
  let misses = 0;
  for (let k = 0; k < rays; k += 1) {
    // Half the rays start on an atom, as shadow and bounce rays do; the rest anywhere around the box.
    const on = Math.floor((rand() * p.spheres.length) / 4);
    const o: V = k % 2 === 0
      ? [p.spheres[4 * on]!, p.spheres[4 * on + 1]! + p.spheres[4 * on + 3]! + 0.012, p.spheres[4 * on + 2]!]
      : [(rand() * 2 - 0.5) * side, (rand() * 2 - 0.5) * side, (rand() * 2 - 0.5) * side];
    const aim = [rand() * 2 - 1, rand() * 2 - 1, k % 11 === 0 ? 0 : rand() * 2 - 1] as V;
    const length = Math.hypot(...aim);
    const d = aim.map((v) => v / length) as V;
    const want = brute(p, o, d);
    if (want === Infinity) misses += 1;
    else hits += 1;
    const got = walk(p, o, d);
    if (want === Infinity) expect(got).toBe(Infinity);
    else expect(got).toBeCloseTo(want, 4);
  }
  expect(hits).toBeGreaterThan(rays / 20);
  expect(misses).toBeGreaterThan(rays / 20);
}

describe("the traced scene", () => {
  it.each([[1, 1, 4], [2, 2, 4], [3, 27, 4], [4, 256, 7], [5, 1000, 25]])("finds what a search of all atoms finds (scene %i: %i atoms)", (seed, count, side) => {
    const rand = random(seed);
    expectSameHits(rand, scene(rand, count, side, () => 0.2 + 0.35 * rand()), side, 600);
  });

  it("does so for the largest traced system, dense and very thin", () => {
    const rand = random(11);
    expectSameHits(rand, scene(rand, MAX_TRACED, 17, () => 0.55), 17, 250);
    expectSameHits(rand, scene(rand, MAX_TRACED, 160, () => 0.55), 160, 400);
  });

  it("keeps every cell within what the shader reads, also with unlike sizes", () => {
    const rand = random(13);
    for (const p of [scene(rand, MAX_TRACED, 17, () => 0.55), scene(rand, MAX_TRACED, 18, (i) => (i % 2 ? 0.55 : 0.22))]) {
      const counts = Array.from({ length: p.grid.cells.length / 4 }, (_, c) => p.grid.cells[4 * c + 1]!);
      expect(Math.max(...counts)).toBeLessThanOrEqual(MAX_PER_CELL);
    }
  });

  it("packs center, radius, albedo and openness into texels", () => {
    const p = packScene({
      positions: Float32Array.of(1, 2, 3), radius: Float32Array.of(0.5), albedo: Float32Array.of(0.1, 0.2, 0.3),
      open: Float32Array.of(9, 9, 9, 0.25),
    });
    expect(Array.from(p.spheres)).toEqual([1, 2, 3, 0.5]);
    expect(Array.from(p.surfaces)).toEqual([0.1, 0.2, 0.3, 0.25].map((v) => expect.closeTo(v, 6)));
  });
});
