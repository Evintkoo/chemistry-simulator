import type { ImportOptions, MaterialsStructure, QuantumStructure } from "@bstudio/contracts";
import * as fc from "fast-check";
import { expect, it } from "vitest";
import { MAX_FILE_BYTES, parseStructure } from "./import.ts";

const bytes = (text: string) => new TextEncoder().encode(text);
const XYZ: ImportOptions = { format: "xyz", units: "lj_reduced", cell: [10, 10, 10] };
const EXT: ImportOptions = { format: "extxyz", units: "lj_reduced" };
const MOL: ImportOptions = { format: "molecule_xyz", units: "angstrom", charge: 0, multiplicity: 1 };

const file = (rows: string[], comment = "", count = rows.length) => bytes([String(count), comment, ...rows].join("\n") + "\n");

function materials(text: Uint8Array, options: ImportOptions) {
  const got = parseStructure(text, options);
  if (!got.ok) throw new Error(got.error.message);
  return { structure: got.value.structure as MaterialsStructure, warnings: got.value.warnings };
}

function expectRefused(text: Uint8Array, options: ImportOptions, code: string, path: string, reason: string) {
  expect(parseStructure(text, options)).toMatchObject({ ok: false, error: { code, issues: [{ path, code: reason }] } });
}

it("plain XYZ wraps into the cell and records the image", () => {
  const { structure, warnings } = materials(file(["Ar -0.1 5 10"]), XYZ);
  expect(structure.atoms.positions).toEqual([[9.9, 5, 0]]);
  expect(structure.atoms.images).toEqual([[-1, 0, 1]]);
  expect(structure.atoms.ids).toEqual([1]);
  expect(structure.species).toEqual(["A"]);
  expect(warnings.map((w) => w.code)).toEqual(["species_renamed"]);
});

it("extended XYZ reads an orthorhombic lattice and warns about other keys", () => {
  const comment = 'Lattice="4 0 0 0 5 0 0 0 6" Properties=species:S:1:pos:R:3 energy=-1.0';
  const { structure, warnings } = materials(file(["A 1 2 3"], comment), EXT);
  expect(structure.cell).toEqual([4, 5, 6]);
  expect(warnings.map((w) => w.message)).toEqual(["key energy is ignored"]);
});

it("refuses each bad file with its line (F9)", () => {
  expectRefused(file(["A 1 1 1"], "", 2), XYZ, "scientific_validation", "/line/4", "count_mismatch");
  expectRefused(file(["A 1 1 1", "A 2 2 2"], "", 1), XYZ, "scientific_validation", "/line/4", "extra_lines");
  expectRefused(bytes("x\n\nA 1 1 1\n"), XYZ, "scientific_validation", "/line/1", "atom_count");
  expectRefused(file(["A 1 1"]), XYZ, "scientific_validation", "/line/3", "bad_row");
  expectRefused(file(["A 1 1 1", "A 1 NaN 1"]), XYZ, "scientific_validation", "/line/4", "non_finite");
  expectRefused(file(["A 1 1e999 1"]), XYZ, "scientific_validation", "/line/3", "non_finite");
  expectRefused(file(["Ar 1 1 1", "Kr 2 2 2"]), XYZ, "scientific_validation", "/line/4", "multiple_species");
  expectRefused(file(["A 1 1 1"], 'Lattice="4 1 0 0 5 0 0 0 6"'), EXT, "unsupported", "/line/2", "non_orthorhombic");
  expectRefused(file(["A 1 1 1"], "Properties=species:S:1:pos:R:3:vel:R:3"), EXT, "unsupported", "/line/2", "properties");
  expectRefused(file(["A 1 1 1"]), { format: "xyz", units: "lj_reduced" }, "scientific_validation", "/cell", "cell_required");
  expectRefused(file(["Xx 0 0 0"]), MOL, "scientific_validation", "/line/3", "unknown_element");
  expectRefused(new Uint8Array([49, 10, 0xff, 10]), XYZ, "scientific_validation", "/file", "invalid_utf8");
});

it("limits the line length to 4096 bytes and the file to 64 MiB", () => {
  expect(parseStructure(file(["A 1 1 1"], "c".repeat(4096)), XYZ).ok).toBe(true);
  expectRefused(file(["A 1 1 1"], "c".repeat(4097)), XYZ, "scientific_validation", "/line/2", "line_too_long");
  // Padded with blank lines of legal length.
  const big = new Uint8Array(MAX_FILE_BYTES + 1).fill(32);
  for (let i = 0; i < big.length; i += 4000) big[i] = 10;
  big.set(file(["A 1 1 1"]));
  expect(parseStructure(big.subarray(0, MAX_FILE_BYTES), XYZ).ok).toBe(true);
  expectRefused(big, XYZ, "payload_too_large", "/file", "file_too_large");
}, 60_000); // two passes over 64 MiB: ten seconds when every line is counted

it("limits materials to 32768 atoms and molecules to 64", () => {
  const grid = (n: number) => Array.from({ length: n }, (_, i) => `A ${i % 33} ${Math.floor(i / 33) % 33} ${Math.floor(i / 1089)}`);
  const big: ImportOptions = { format: "xyz", units: "lj_reduced", cell: [40, 40, 40] };
  expect(parseStructure(file(grid(32768)), big).ok).toBe(true);
  expectRefused(file(grid(32769)), big, "scientific_validation", "/line/1", "atom_count");
  const chain = (n: number) => Array.from({ length: n }, (_, i) => `He ${i} 0 0`);
  expect(parseStructure(file(chain(64)), MOL).ok).toBe(true);
  expectRefused(file(chain(65)), MOL, "scientific_validation", "/line/1", "atom_count");
});

it("converts a molecule to bohr", () => {
  const got = parseStructure(file(["H 0 0 0", "H 0 0 0.74"]), MOL);
  if (!got.ok) throw new Error(got.error.message);
  const s = got.value.structure as QuantumStructure;
  expect(s.atoms.map((a) => a.z)).toEqual([1, 1]);
  expect(Math.abs(s.atoms[1].xyz_bohr[2] - 0.74 / 0.529177210903)).toBeLessThan(1e-12);
  expect(parseStructure(file(["H 0 0 0", "H 0 0 0.74"]), { ...MOL, multiplicity: 2 })).toMatchObject({
    ok: false, error: { code: "scientific_validation", issues: [{ path: "/multiplicity" }] },
  });
});

it("reads back what it writes", () => {
  const coordinate = fc.integer({ min: 0, max: 999 }).map((k) => k / 100);
  const atoms = fc.uniqueArray(fc.tuple(coordinate, coordinate, coordinate), { minLength: 1, maxLength: 20, selector: (p) => p.join(" ") });
  fc.assert(fc.property(atoms, (positions) => {
    const text = file(positions.map((p) => `A ${p.join(" ")}`), 'Lattice="10 0 0 0 10 0 0 0 10"');
    const { structure } = materials(text, EXT);
    expect(structure.atoms.positions).toEqual(positions);
    expect(structure.atoms.images).toEqual(positions.map(() => [0, 0, 0]));
  }));
});

it("refuses a file with nothing but blank lines", () => {
  expectRefused(bytes(""), XYZ, "scientific_validation", "/line/1", "atom_count");
  expectRefused(bytes("\n \n\n"), XYZ, "scientific_validation", "/line/1", "atom_count");
});

it("counts the extra lines of a file far longer than any structure", () => {
  const rows = Array.from({ length: 32772 }, () => "A 1 1 1");
  expectRefused(file(rows, "", 1), XYZ, "scientific_validation", "/line/4", "extra_lines");
});

it("warns for a key without a value and needs nine lattice numbers", () => {
  const got = materials(file(["A 1 1 1"], 'Lattice="9 0 0 0 9 0 0 0 9" flag'), EXT);
  expect(got.warnings).toEqual([{ path: "/line/2", code: "ignored_key", message: "key flag is ignored" }]);
  for (const lattice of ['"9 0 0 0 9 0 0 0"', '"9 0 0 0 9 0 0 0 x"', ""]) {
    expectRefused(file(["A 1 1 1"], `Lattice=${lattice}`), EXT, "scientific_validation", "/line/2", "invalid_cell");
  }
});

it("refuses a given cell without three positive edges", () => {
  for (const cell of [[0, 10, 10], [10, 10], [10, 10, Infinity]]) {
    const options = { format: "xyz", units: "lj_reduced", cell } as unknown as ImportOptions;
    expectRefused(file(["A 1 1 1"]), options, "scientific_validation", "/cell", "invalid_cell");
  }
});

it("keeps a coordinate just below zero inside the cell", () => {
  const { structure } = materials(file(["A -1e-18 1 1"]), XYZ);
  expect(structure.atoms.positions[0]).toEqual([0, 1, 1]);
  expect(structure.atoms.images[0]).toEqual([0, 0, 0]);
});

it("refuses a coordinate more than 2^31 cells away", () => {
  expectRefused(file(["A 30000000000 1 1"]), XYZ, "scientific_validation", "/line/3", "out_of_range");
});

it("takes molecule coordinates in bohr unchanged", () => {
  const got = parseStructure(file(["H 0 0 0", "H 0 0 1.4"]), { ...MOL, units: "bohr" } as ImportOptions);
  expect(got.ok && (got.value.structure as QuantumStructure).atoms[1].xyz_bohr).toEqual([0, 0, 1.4]);
});

it("does not turn a programming error into a refusal", () => {
  expect(() => parseStructure(null as unknown as Uint8Array, XYZ)).toThrow(TypeError);
});

it("never stores a negative position when the box count rounds up", () => {
  const { structure } = materials(file([`A ${7 * 1.1 - 8.9e-16} 0 0`]), { format: "xyz", units: "lj_reduced", cell: [1.1, 1.1, 1.1] });
  expect(structure.atoms.positions[0][0]).toBeGreaterThanOrEqual(0);
  expect(structure.atoms.positions[0][0]).toBeLessThan(1.1);
  expect(structure.atoms.images[0][0]).toBe(6);
});

it("warns that plain XYZ ignores a Lattice", () => {
  const { structure, warnings } = materials(file(["A 1 1 1"], 'Lattice="5 0 0 0 5 0 0 0 5"'), { format: "xyz", units: "lj_reduced", cell: [9, 9, 9] });
  expect(structure.cell).toEqual([9, 9, 9]);
  expect(warnings).toEqual([{ path: "/line/2", code: "ignored_key", message: "plain XYZ ignores Lattice; the typed cell is used" }]);
});

it("applies the coordinate limit to angstrom input after the conversion to bohr", () => {
  // 1,000,000 bohr is 529177.2109... angstrom.
  expect(parseStructure(file(["He 529177 0 0"]), MOL).ok).toBe(true);
  const got = parseStructure(file(["He 529178 0 0"]), MOL);
  expect(got).toMatchObject({ ok: false, error: {
    code: "scientific_validation",
    message: "An atom is too far from the origin: coordinates may be at most 1,000,000 bohr.",
  } });
});
