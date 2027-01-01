import { describe, expect, it } from "vitest";
import { outline, toModel } from "./model.ts";
import { surfaceLevels } from "./surfaces.ts";
import type { StageFrame } from "./types.ts";

const atoms: StageFrame = {
  header: { seq: 1, kind: "atoms", step: 0, total: 10, cell: [4, 4, 4], scalar_name: "speed", arrays: [] },
  arrays: { positions: Float32Array.of(0, 0, 0, 1, 1, 1), scalar: Float32Array.of(1, 2) },
};
const water = [{ z: 8, position: [0, 0, 0] as const }, { z: 1, position: [1.81, 0, 0] as const }, { z: 1, position: [-0.45, 1.75, 0] as const }];

describe("toModel", () => {
  it("reads a particle frame", () => {
    const model = toModel({ kind: "frame", frame: atoms });
    expect(model.count).toBe(2);
    expect(model.box).toEqual([4, 4, 4]);
    expect(model.scalarName).toBe("speed");
    expect(model.bonds).toHaveLength(0);
    expect(outline(model).points).toHaveLength(24);
  });

  it("draws balls and bonds for a molecule, and full spheres on request", () => {
    const ball = toModel({ kind: "molecule", unit: "bohr", atoms: water });
    const sphere = toModel({ kind: "molecule", unit: "bohr", atoms: water }, "sphere");
    expect(ball.bonds).toHaveLength(4);
    expect(sphere.bonds).toHaveLength(0);
    expect(sphere.radius[0]).toBeGreaterThan(ball.radius[0]!);
    expect(ball.labels).toEqual(["O", "H", "H"]);
  });

  it("reads a density frame with its grid", () => {
    const model = toModel({
      kind: "frame",
      frame: {
        header: { seq: 1, kind: "density", step: 1, total: null, atoms: [{ z: 8, xyz_bohr: [0, 0, 0] }], origin: [-4, -4, -4], spacing: 0.5, arrays: [{ name: "density", shape: [2, 3, 4] }] },
        arrays: { density: new Float32Array(24) },
      },
    });
    expect(model.field?.grid).toEqual({ origin: [-4, -4, -4], axes: [[0.5, 0, 0], [0, 0.5, 0], [0, 0, 0.5]], shape: [2, 3, 4] });
    expect(model.unit).toBe("bohr");
  });

  it("keeps the ids of an edited structure", () => {
    const model = toModel({ kind: "structure", unit: "sigma", cell: [[3, 0, 0], [0, 3, 0], [0, 0, 3]], atoms: [{ id: 7, position: [1, 1, 1], species: "Ar", colorIndex: 0, radius: 0.5 }] });
    expect(model.ids).toEqual([7]);
    expect(model.box).toEqual([3, 3, 3]);
  });

  it("chooses surfaces for densities and orbitals", () => {
    expect(surfaceLevels(false, null).map((l) => l.iso)).toEqual([0.02, 0.15]);
    expect(surfaceLevels(true, null).map((l) => l.negate)).toEqual([false, true]);
    expect(surfaceLevels(false, 0.1)).toHaveLength(1);
  });

  it("frames a small molecule with the room of its cloud, shown or not", () => {
    const h2 = [{ z: 1, position: [0, 0, 0] as const }, { z: 1, position: [1.4, 0, 0] as const }];
    const bare = outline(toModel({ kind: "molecule", unit: "bohr", atoms: h2 }));
    const clouded = outline(toModel({
      kind: "density", atoms: h2.map((a) => ({ z: a.z, xyz_bohr: a.position })),
      grid: { origin: [-4, -4, -4], axes: [[8, 0, 0], [0, 8, 0], [0, 0, 8]], shape: [2, 2, 2] }, field: new Float64Array(8),
    }));
    expect(bare.pad).toEqual(clouded.pad);
    expect(bare.pad[0]).toBeGreaterThan(2);
  });
});

it("keeps a color range that is given for a trajectory", () => {
  const trajectory = { kind: "trajectory" as const, positions: Float32Array.of(0, 0, 0), cell: null, scalar: Float32Array.of(1), scalarName: "speed" as const };
  expect(toModel({ ...trajectory, scalarRange: [0, 5] }).scalarRange).toEqual([0, 5]);
  expect(toModel(trajectory).scalarRange).toBeUndefined();
});

it("takes unwrapped positions as they are and straight distances on request", () => {
  const data = { kind: "structure" as const, atoms: [], cell: null, unit: "sigma" };
  expect([toModel(data).free, toModel(data).straight]).toEqual([false, false]);
  expect([toModel({ ...data, wrapped: false }).free, toModel({ ...data, minimumImage: false }).straight]).toEqual([true, true]);
});

it("colors the species of a stored frame by element, else by their order, else as particles", () => {
  const frame = (species: string[]) => toModel({ kind: "trajectory", positions: Float64Array.of(0, 0, 0, 1, 0, 0), cell: [4, 4, 4], species });
  const colors = (m: ReturnType<typeof toModel>) => [Array.from(m.colors.slice(0, 3)), Array.from(m.colors.slice(3))];
  const elements = colors(frame(["O", "H"]));
  expect(elements[0]).not.toEqual(elements[1]);
  const named = colors(frame(["A", "B"]));
  expect(named[0]).not.toEqual(named[1]);
  const plain = colors(frame(["A", "A"]));
  expect(plain[0]).toEqual(plain[1]);
  expect(frame(["A", "B"]).labels).toEqual(["A", "B"]);
});

it("reads a density frame without its array, and a structure whose cell is not a box", () => {
  const header = { seq: 0, kind: "density" as const, step: 0, total: null, arrays: [] };
  const empty = toModel({ kind: "frame", frame: { header, arrays: {} } });
  expect([empty.count, empty.field]).toEqual([0, null]);
  const full = toModel({ kind: "frame", frame: {
    header: { ...header, origin: [0, 0, 0], spacing: [1, 2, 3], atoms: [{ z: 1, xyz_bohr: [0, 0, 0] }], arrays: [{ name: "density", shape: [1, 1, 1] }] },
    arrays: { density: new Float32Array(1) },
  } });
  expect(full.field?.grid.axes).toEqual([[1, 0, 0], [0, 2, 0], [0, 0, 3]]);
  const skew = toModel({ kind: "structure", unit: "sigma", cell: [[4, 1, 0], [0, 4, 0], [0, 0, 4]], atoms: [] });
  expect(skew.box).toBeNull();
  expect(toModel({ kind: "frame", frame: { header: { ...header, kind: "atoms" }, arrays: {} } }).count).toBe(0);
});

it("keeps a size where atoms lie on each other, and reads a molecule given in angstrom", () => {
  const atom = (id: number) => ({ id, species: "Ar", colorIndex: 0, radius: 0.5, position: [1, 1, 1] as [number, number, number] });
  const stacked = toModel({ kind: "structure", unit: "sigma", cell: [[4, 0, 0], [0, 4, 0], [0, 0, 4]], atoms: [atom(1), atom(2)] });
  expect(stacked.fill).toBe(1);
  const angstrom = toModel({ kind: "molecule", unit: "angstrom", atoms: [{ z: 1, position: [0, 0, 0] }] });
  const bohr = toModel({ kind: "molecule", unit: "bohr", atoms: [{ z: 1, position: [0, 0, 0] }] });
  expect(bohr.radius[0]!).toBeGreaterThan(angstrom.radius[0]!);
});
