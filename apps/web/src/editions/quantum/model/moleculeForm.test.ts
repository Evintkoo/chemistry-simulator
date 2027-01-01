import { expect, it } from "vitest";
import type { QuantumStructure } from "@bstudio/contracts";
import { frozen } from "../../../app/testModules.ts";
import {
  addAtom, angleDeg, atomRows, editAtom, electrons, emptyMolecule, formIssues, measure, nextAtomId, removeAtoms,
} from "./moleculeForm.ts";
import { moleculeOf } from "./molecules.ts";
import { moleculeScene, symbolOf } from "./moleculeForm.ts";

const h2: QuantumStructure = frozen({
  schema: "structure.quantum/1", charge: 0, multiplicity: 1,
  atoms: [{ id: 1, z: 1, xyz_bohr: [0, 0, 0] as [number, number, number] }, { id: 2, z: 1, xyz_bohr: [0, 0, 1.4] as [number, number, number] }],
});

const paths = (r: ReturnType<typeof electrons>) => (r.ok ? [] : r.error.map((i) => i.path));

it("rejects an odd count at /charge and a triplet at /multiplicity", () => {
  expect(paths(electrons([1, 1], "1", "1"))).toEqual(["/charge"]);
  expect(paths(electrons([1, 1], "0", "3"))).toEqual(["/multiplicity"]);
  expect(paths(electrons([1, 1], "0.5", "1"))).toEqual(["/charge"]);
});

it("counts the electrons of water", () => {
  const water = frozen([8, 1, 1]);
  expect(electrons(water, "0", "1")).toEqual({ ok: true, value: { nElectrons: 10, nOcc: 5 } });
  expect(electrons(water, "2", "1")).toEqual({ ok: true, value: { nElectrons: 8, nOcc: 4 } });
  expect(electrons(water, "-2", "1")).toEqual({ ok: true, value: { nElectrons: 12, nOcc: 6 } });
});

it("measures 90 degrees between orthogonal unit vectors", () => {
  expect(angleDeg([1, 0, 0], [0, 0, 0], [0, 1, 0])).toBe(90);
});

it("says when an atom is too far from the origin, however the coordinate was typed", () => {
  const FAR = "An atom is too far from the origin: coordinates may be at most 1,000,000 bohr.";
  for (const [raw, unit] of [["1000001", "bohr"], ["529178", "angstrom"]] as const) {
    const moved = editAtom(h2, 1, "x", raw, unit);
    expect(moved.ok && formIssues(moved.value).map((i) => i.message)).toEqual([FAR]);
  }
  const near = editAtom(h2, 1, "x", "529177", "angstrom");
  expect(near.ok && formIssues(near.value)).toEqual([]);
});

it("reports overlap, element range and multiplicity", () => {
  expect(formIssues(h2)).toEqual([]);
  expect(formIssues(emptyMolecule).map((i) => i.path)).toEqual(["/atoms"]);
  const close = addAtom(h2, 3, 1, [0, 0, 1.4 + 0.099]);
  expect(formIssues(close).map((i) => i.code)).toContain("overlapping_atoms");
  expect(formIssues(addAtom(h2, 3, 11, [5, 0, 0])).map((i) => i.path)).toContain("/atoms/2/z");
  expect(formIssues({ ...h2, multiplicity: 3 }).map((i) => i.path)).toEqual(["/multiplicity"]);
});

it("stores typed angstrom as bohr and leaves the structure alone on bad text", () => {
  const moved = editAtom(h2, 2, "z", "0.74", "angstrom");
  expect(moved.ok && moved.value.atoms[1]!.xyz_bohr[2]).toBe(0.74 / 0.529177210903);
  expect(editAtom(h2, 2, "z", "1e999", "bohr").ok).toBe(false);
  expect(editAtom(h2, 2, "z", "", "bohr").ok).toBe(false);
  expect(editAtom(h2, 2, "species", "Na", "bohr").ok).toBe(false);
  const oxygen = editAtom(h2, 1, "species", "o", "bohr");
  expect(oxygen.ok && oxygen.value.atoms[0]!.z).toBe(8);
  expect(atomRows(h2, "bohr", { "2.z": "1e" })[1]!.raw).toEqual(["0", "0", "1e"]);
});

it("never gives a deleted id back", () => {
  const without = removeAtoms(h2, [2]);
  expect(without.atoms.map((a) => a.id)).toEqual([1]);
  expect(nextAtomId([without, h2])).toBe(3);
});

it("gives a distance for two nuclei and an angle for three", () => {
  expect(measure(h2, [1, 2])).toEqual({ kind: "distance", bohr: 1.4, angstrom: 1.4 * 0.529177210903 });
  const bent = addAtom(h2, 3, 1, [1.4, 0, 0]);
  expect(measure(bent, [2, 1, 3])).toEqual({ kind: "angle", degrees: 90 });
  expect(measure(h2, [1])).toBeNull();
});

it("reads bohr as it is, sets the y axis, and draws an element it does not know", () => {
  const got = editAtom(moleculeOf("h2"), 1, "y", "2", "bohr");
  expect(got.ok && got.value.atoms[0]!.xyz_bohr[1]).toBe(2);
  const odd = { ...moleculeOf("h2"), atoms: [{ id: 1, z: 92, xyz_bohr: [0, 0, 0] as [number, number, number] }] };
  expect(symbolOf(92)).toBe("Z92");
  expect(moleculeScene(odd, "bohr").atoms[0]).toMatchObject({ species: "Z92", radius: 0.6 });
});
