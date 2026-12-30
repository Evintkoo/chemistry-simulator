import type { MaterialsStructure, QuantumStructure } from "@bstudio/contracts";
import { expect, it } from "vitest";
import { closePair, validateStructure } from "./validate.ts";

const pair = (gap: number, ids = [1, 2]): MaterialsStructure => ({
  schema: "structure.materials/1", cell: [10, 10, 10], species: ["A"], mass: 1,
  atoms: { ids, species_index: [0, 0], positions: [[1, 1, 1], [1 + gap, 1, 1]], images: [[0, 0, 0], [0, 0, 0]] },
  provenance: { kind: "test", params: {}, parent_sha256: null },
} as MaterialsStructure);

const hydrogen = (gap: number, multiplicity = 1): QuantumStructure => ({
  schema: "structure.quantum/1", charge: 0, multiplicity,
  atoms: [{ id: 1, z: 1, xyz_bohr: [0, 0, 0] }, { id: 2, z: 1, xyz_bohr: [0, 0, gap] }],
} as QuantumStructure);

const codes = (s: MaterialsStructure | QuantumStructure) => validateStructure(s).map((i) => i.code);

it("rejects a materials pair at 0.9e-8 and accepts 1.1e-8", () => {
  expect(codes(pair(0.9e-8))).toEqual(["overlapping_atoms"]);
  expect(codes(pair(1.1e-8))).toEqual([]);
});

it("rejects a duplicate id", () => {
  expect(codes(pair(1, [3, 3]))).toEqual(["duplicate_id"]);
});

it("rejects nuclei at 0.099 bohr, accepts 0.101, checks parity", () => {
  expect(codes(hydrogen(0.099))).toEqual(["overlapping_atoms"]);
  expect(codes(hydrogen(0.101))).toEqual([]);
  expect(codes(hydrogen(1.4, 2))).toEqual(["electron_parity"]);
});

it("finds a pair across a periodic face only with a cell", () => {
  const atoms = [[0.1, 5, 5], [9.9, 5, 5]];
  expect(closePair(atoms, 0.3, [10, 10, 10])).toEqual([0, 1]);
  expect(closePair(atoms, 0.3, null)).toBeNull();
  expect(closePair(atoms, 0.19, [10, 10, 10])).toBeNull();
});

it("refuses molecules the engine cannot calculate", () => {
  const codes = (s: QuantumStructure) => validateStructure(s).map((i) => [i.path, i.code]);
  expect(codes(hydrogen(1.4))).toEqual([]);
  expect(codes(hydrogen(1.4, 3))).toEqual([["/multiplicity", "unsupported_multiplicity"]]);
  const pair = (z: number, charge: number): QuantumStructure => ({
    schema: "structure.quantum/1", charge, multiplicity: 1,
    atoms: [{ id: 1, z: 1, xyz_bohr: [0, 0, 0] }, { id: 2, z, xyz_bohr: [0, 0, 5] }],
  });
  expect(codes(pair(10, 1))).toEqual([]);
  expect(codes(pair(11, 0))).toEqual([["/atoms/1/z", "unsupported_element"]]);
});
