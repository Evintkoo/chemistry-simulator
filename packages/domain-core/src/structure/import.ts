// XYZ, extended XYZ and molecule XYZ to a canonical structure.
import type { CanonicalStructure, ImportOptions, Issue, MaterialsStructure, QuantumStructure } from "@bstudio/contracts";
import constants from "@bstudio/contracts/constants.json" with { type: "json" };
import { err, ok } from "../base/index.ts";
import type { DomainError, ErrorCode, Result } from "../base/index.ts";
import { MAX_MATERIALS_ATOMS, MAX_QUANTUM_ATOMS, validateStructure } from "./validate.ts";

export const MAX_FILE_BYTES = 67108864;
export const MAX_LINE_BYTES = 4096;

export type ParsedStructure = { structure: CanonicalStructure; warnings: Issue[] };

const SYMBOLS = ("H He Li Be B C N O F Ne Na Mg Al Si P S Cl Ar K Ca Sc Ti V Cr Mn Fe Co Ni Cu Zn Ga Ge As Se Br Kr " +
  "Rb Sr Y Zr Nb Mo Tc Ru Rh Pd Ag Cd In Sn Sb Te I Xe Cs Ba La Ce Pr Nd Pm Sm Eu Gd Tb Dy Ho Er Tm Yb Lu Hf Ta W Re Os " +
  "Ir Pt Au Hg Tl Pb Bi Po At Rn Fr Ra Ac Th Pa U Np Pu Am Cm Bk Cf Es Fm Md No Lr Rf Db Sg Bh Hs Mt Ds Rg Cn Nh Fl Mc Lv Ts Og").split(" ");

const NUMBER = /^[+-]?(\d+(\.\d*)?|\.\d+)([eE][+-]?\d+)?$/;
const toNumber = (token: string): number => (NUMBER.test(token) ? Number(token) : Number.NaN);

class Refused extends Error {
  constructor(readonly code: ErrorCode, readonly path: string, readonly reason: string, message: string) {
    super(message);
  }
}

function fail(line: number, reason: string, message: string, code: ErrorCode = "scientific_validation"): never {
  throw new Refused(code, `/line/${line}`, reason, `line ${line}: ${message}`);
}

/**
 * The lines up to the last one that is not blank. Each line is decoded on its own, so a 64 MiB file is never held a
 * second time as one string; the line limit keeps a file of newlines from building millions of them.
 */
function splitLines(bytes: Uint8Array): string[] {
  if (bytes.length > MAX_FILE_BYTES) throw new Refused("payload_too_large", "/file", "file_too_large", "the file is larger than 64 MiB");
  const first = new TextDecoder("utf-8", { fatal: true }); // drops a byte order mark at the start of the file
  const later = new TextDecoder("utf-8", { fatal: true, ignoreBOM: true });
  const lines: string[] = [];
  let used = 0; // the number of the last line that is not blank
  let start = 0;
  let line = 1;
  let utf8 = true;
  for (let i = 0; i <= bytes.length; i++) {
    if (i < bytes.length && bytes[i] !== 10) continue;
    const end = i > start && bytes[i - 1] === 13 ? i - 1 : i;
    if (end - start > MAX_LINE_BYTES) fail(line, "line_too_long", `longer than ${MAX_LINE_BYTES} bytes`);
    let text = "";
    if (utf8 && end > start) {
      try {
        text = (line === 1 ? first : later).decode(bytes.subarray(start, end));
      } catch {
        utf8 = false; // reported once every line length is checked
      }
    }
    if (text.trim() !== "") used = line;
    // Padded rows are kept as their tokens only; 64 MiB of spaces must not stay in memory as text.
    if (line > 2 && text.length > 128) text = text.trim().split(/\s+/).join(" ");
    if (lines.length < MAX_MATERIALS_ATOMS + 3) lines.push(text);
    start = i + 1;
    line++;
  }
  if (!utf8) throw new Refused("scientific_validation", "/file", "invalid_utf8", "the file is not valid UTF-8");
  if (used === 0) return [""];
  if (used <= lines.length) {
    lines.length = used;
    lines[used - 1] = lines[used - 1].trimEnd();
  }
  return lines;
}

type Row = { line: number; species: string; xyz: [number, number, number] };

function readFrame(lines: string[], maxAtoms: number): { comment: string; rows: Row[] } {
  const head = lines[0].trim(); // splitLines gives at least one line
  if (!/^\d+$/.test(head)) fail(1, "atom_count", "the first line must be the atom count");
  const count = Number(head);
  if (count < 1 || count > maxAtoms) fail(1, "atom_count", `1 to ${maxAtoms} atoms are allowed`);
  if (lines.length < count + 2) fail(Math.max(lines.length, 1) + 1, "count_mismatch", `${count} atoms declared, the file ends early`);
  if (lines.length > count + 2) fail(count + 3, "extra_lines", "more lines than the declared atoms; only one frame is allowed");
  const rows = lines.slice(2).map((text, i): Row => {
    const tokens = text.trim().split(/\s+/);
    if (tokens.length !== 4) fail(i + 3, "bad_row", "expected an element and three coordinates");
    const xyz: [number, number, number] = [toNumber(tokens[1]), toNumber(tokens[2]), toNumber(tokens[3])];
    if (!xyz.every(Number.isFinite)) fail(i + 3, "non_finite", "coordinates must be finite numbers");
    return { line: i + 3, species: tokens[0], xyz };
  });
  return { comment: lines[1], rows };
}

/** Lattice of an extended XYZ comment, if it has one; other keys become warnings. */
function readExtended(comment: string, warnings: Issue[]): [number, number, number] | null {
  let lattice: [number, number, number] | null = null;
  const pattern = /([A-Za-z_][A-Za-z0-9_\-]*)(?:=("[^"]*"|\S*))?/g;
  for (const match of comment.matchAll(pattern)) {
    const key = match[1];
    const value = (match[2] ?? "").replace(/^"|"$/g, "").trim();
    if (key === "Lattice") {
      const v = value.split(/\s+/).map(toNumber);
      if (v.length !== 9 || !v.every(Number.isFinite)) fail(2, "invalid_cell", "Lattice needs nine numbers");
      if ([1, 2, 3, 5, 6, 7].some((i) => v[i] !== 0)) fail(2, "non_orthorhombic", "only orthorhombic lattices are supported", "unsupported");
      lattice = [v[0], v[4], v[8]];
    } else if (key === "Properties") {
      if (value !== "species:S:1:pos:R:3") fail(2, "properties", "only Properties=species:S:1:pos:R:3 is supported", "unsupported");
    } else {
      warnings.push({ path: "/line/2", code: "ignored_key", message: `key ${key} is ignored` });
    }
  }
  return lattice;
}

function materials(lines: string[], options: Extract<ImportOptions, { units: "lj_reduced" }>, warnings: Issue[]): MaterialsStructure {
  const { comment, rows } = readFrame(lines, MAX_MATERIALS_ATOMS);
  if (options.format === "xyz" && /\bLattice\s*=/.test(comment)) {
    warnings.push({ path: "/line/2", code: "ignored_key", message: "plain XYZ ignores Lattice; the typed cell is used" });
  }
  const cell = (options.format === "extxyz" ? readExtended(comment, warnings) : null) ?? options.cell;
  if (cell === undefined) {
    throw new Refused("scientific_validation", "/cell", "cell_required", "this file has no lattice; give the cell");
  }
  if (cell.length !== 3 || !cell.every((edge) => edge > 0 && Number.isFinite(edge))) {
    throw new Refused("scientific_validation", "/cell", "invalid_cell", "the cell needs three finite positive edges");
  }
  const element = rows[0].species;
  const other = rows.find((r) => r.species !== element);
  if (other !== undefined) fail(other.line, "multiple_species", "materials structures have a single species");
  if (element !== "A") warnings.push({ path: "/species", code: "species_renamed", message: `element ${element} is stored as A` });
  const positions: [number, number, number][] = [];
  const images: [number, number, number][] = [];
  for (const row of rows) {
    const position: [number, number, number] = [0, 0, 0];
    const image: [number, number, number] = [0, 0, 0];
    for (let a = 0; a < 3; a++) {
      let shift = Math.floor(row.xyz[a] / cell[a]);
      let x = row.xyz[a] - shift * cell[a];
      if (x < 0) { // the quotient rounded up to the next whole box
        x += cell[a];
        shift -= 1;
      }
      if (x >= cell[a]) { // a tiny negative coordinate rounds up to the far face
        x = 0;
        shift += 1;
      }
      if (Math.abs(shift) > 2147483647) fail(row.line, "out_of_range", "coordinate is too far outside the cell");
      position[a] = x + 0;
      image[a] = shift + 0; // no -0
    }
    positions.push(position);
    images.push(image);
  }
  return {
    schema: "structure.materials/1",
    cell: [cell[0], cell[1], cell[2]],
    species: ["A"],
    mass: 1,
    atoms: { ids: rows.map((_, i) => i + 1), species_index: rows.map(() => 0), positions, images },
    provenance: { kind: "import", params: { format: options.format }, parent_sha256: null },
  } as MaterialsStructure;
}

function molecule(lines: string[], options: Extract<ImportOptions, { format: "molecule_xyz" }>): QuantumStructure {
  const { rows } = readFrame(lines, MAX_QUANTUM_ATOMS);
  const scale = options.units === "angstrom" ? constants.bohr_in_angstrom : 1;
  const atoms = rows.map((row, i) => {
    const z = SYMBOLS.indexOf(row.species) + 1;
    if (z === 0) fail(row.line, "unknown_element", "unknown element symbol");
    return { id: i + 1, z, xyz_bohr: [row.xyz[0] / scale, row.xyz[1] / scale, row.xyz[2] / scale] };
  });
  return { schema: "structure.quantum/1", atoms, charge: options.charge, multiplicity: options.multiplicity } as QuantumStructure;
}

export function parseStructure(bytes: Uint8Array, options: ImportOptions): Result<ParsedStructure, DomainError> {
  const warnings: Issue[] = [];
  try {
    const lines = splitLines(bytes);
    const structure = options.format === "molecule_xyz" ? molecule(lines, options) : materials(lines, options, warnings);
    const issues = validateStructure(structure);
    if (issues.length > 0) return err({ code: "scientific_validation", message: issues[0].message, issues });
    return ok({ structure, warnings });
  } catch (error) {
    if (!(error instanceof Refused)) throw error;
    const { code, path, reason, message } = error;
    return err({ code, message, issues: [{ path, code: reason, message }] });
  }
}
