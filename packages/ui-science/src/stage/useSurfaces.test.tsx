import { afterEach, expect, it } from "vitest";
import { cleanup, renderThemed } from "../../../ui/src/testdata/render.tsx";
import type { Surface } from "./engine.ts";
import { cube } from "../fields/testdata/grid.ts";
import { blend, sameGrid, useSurfaces } from "./useSurfaces.ts";

it("blends two fields on the same grid", () => {
  const grid = cube(2);
  const a = { grid, values: [0, 2], signed: false, iso: null };
  expect(sameGrid(a, { ...a, values: [1, 1] })).toBe(true);
  expect(sameGrid(a, { ...a, grid: cube(3) })).toBe(false);
  expect(Array.from(blend([0, 2], [2, 4], 0.5))).toEqual([1, 3]);
});

afterEach(cleanup);

type Field = Parameters<typeof useSurfaces>[0];
function Probe({ field, apply }: { readonly field: Field; readonly apply: Parameters<typeof useSurfaces>[1] }) {
  useSurfaces(field, apply);
  return null;
}

/** A ball of density in the middle of a grid of `n` points a side. */
const ball = (n: number, scale: number, make: (v: number[]) => ArrayLike<number> = (v) => Float64Array.from(v), signed = false) => ({
  grid: cube(n), signed, iso: null,
  values: make(Array.from({ length: n ** 3 }, (_, i) => {
    const at = [Math.floor(i / n / n), Math.floor(i / n) % n, i % n].map((k) => (k / (n - 1)) * 4 - 2);
    return scale * Math.exp(-at.reduce((sum, v) => sum + v * v, 0));
  })) as Float64Array,
});

it("meshes a field, turns it into the next one, and clears when there is none", async () => {
  const seen: number[] = [];
  const apply = (surfaces: readonly Surface[]) => seen.push(surfaces.length);
  const view = renderThemed(<Probe field={null} apply={null} />);
  view.rerender(<Probe field={ball(12, 1)} apply={null} />);
  view.rerender(<Probe field={null} apply={apply} />);
  expect(seen).toEqual([0]);
  view.rerender(<Probe field={ball(12, 1)} apply={apply} />);
  await expect.poll(() => seen.at(-1), { timeout: 30_000 }).toBe(2);
  const count = seen.length;
  // A newer field while the first blend is under way takes over from it.
  view.rerender(<Probe field={ball(12, 0.6)} apply={apply} />);
  view.rerender(<Probe field={ball(12, 0.8)} apply={apply} />);
  await expect.poll(() => seen.length, { timeout: 30_000 }).toBeGreaterThan(count);
  await new Promise((resolve) => setTimeout(resolve, 1500));
  view.rerender(<Probe field={ball(12, 0.5)} apply={apply} />);
  view.rerender(<Probe field={null} apply={apply} />);
  await expect.poll(() => seen.at(-1)).toBe(0);
  view.unmount();
}, 90_000);

it("meshes both phases of a field in single precision, a large grid as it is, and nothing of a broken one", async () => {
  const seen: number[] = [];
  const apply = (surfaces: readonly Surface[]) => seen.push(surfaces.length);
  const view = renderThemed(<Probe field={ball(52, 1, (v) => Float32Array.from(v), true)} apply={apply} />);
  await expect.poll(() => seen.length, { timeout: 60_000 }).toBeGreaterThan(0);
  view.unmount();
  const small = renderThemed(<Probe field={ball(8, 1, (v) => Float32Array.from(v))} apply={apply} />);
  await expect.poll(() => seen.length, { timeout: 30_000 }).toBeGreaterThan(1);
  small.unmount();
  const broken = renderThemed(<Probe field={ball(60, Number.NaN)} apply={apply} />);
  await expect.poll(() => seen.at(-1), { timeout: 30_000 }).toBe(0);
  broken.unmount();
}, 120_000);

it("drops the meshes of a field that is taken away while they are made", async () => {
  const seen: number[] = [];
  const apply = (surfaces: readonly Surface[]) => seen.push(surfaces.length);
  const view = renderThemed(<Probe field={ball(52, 1)} apply={apply} />);
  view.rerender(<Probe field={null} apply={apply} />);
  await new Promise((resolve) => setTimeout(resolve, 3000));
  expect(seen).toEqual([0]);
  view.unmount();
}, 60_000);
