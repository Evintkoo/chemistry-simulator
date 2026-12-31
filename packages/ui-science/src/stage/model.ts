/** Turns any of the stage's inputs into one flat description of what to draw. */
import { speciesColor } from "@bstudio/design-tokens";
import type { Grid } from "../fields/marchingTetrahedra.ts";
import { findBonds } from "./bonds.ts";
import { hexRgb } from "./colormap.ts";
import { atomicNumber, BOHR_PER_ANGSTROM, element } from "./elements.ts";
import { material } from "./look.ts";
import type { StageData, StageStyle, Vec3 } from "./types.ts";

export type Model = {
  readonly count: number;
  /** [N,3] in display units. */
  readonly positions: Float32Array;
  readonly ids: readonly number[] | null;
  readonly labels: readonly string[] | null;
  readonly radius: Float32Array;
  /** What `radius` is multiplied by to fill space: neighbors at their closest then touch. */
  readonly fill: number;
  /** [N,3] species colors. */
  readonly colors: Float32Array;
  /** [N,2] roughness and metalness. */
  readonly material: Float32Array;
  readonly scalar: ArrayLike<number> | null;
  readonly scalarName: "speed" | "energy" | "force" | null;
  /** A range to use as it is for the scalar colors. */
  readonly scalarRange?: readonly [number, number];
  /** Side lengths of a periodic orthorhombic cell, for wrapping and distances. */
  readonly box: Vec3 | null;
  /** Positions are not wrapped into the cell. */
  readonly free?: boolean;
  /** Distances are straight, not to the nearest image. */
  readonly straight?: boolean;
  /** Edge vectors of the frame to draw, from the origin. */
  readonly edges: readonly [Vec3, Vec3, Vec3] | null;
  /** Pairs of atom indices. */
  readonly bonds: Uint32Array;
  readonly field: { readonly grid: Grid; readonly values: ArrayLike<number>; readonly signed: boolean; readonly iso: number | null } | null;
  readonly unit: string;
  /** Changes when the camera should fit again. */
  readonly key: string;
};

/** Sphere radius for atoms of a particle model, in its length unit (sigma). */
export const PARTICLE_RADIUS = 0.38;
/** Space filling: half the distance of closest approach, a little under the potential's minimum of 1.122. */
export const PARTICLE_FILLED = 0.55;
/** The single-species color of a particle model. */
const PARTICLE_COLOR = "#8FB7FF";
const NO_BONDS = new Uint32Array(0);
/** Drawn radius of an element against its covalent radius. */
const BALL = 0.42;

const edgesOf = (box: Vec3): [Vec3, Vec3, Vec3] => [[box[0], 0, 0], [0, box[1], 0], [0, 0, box[2]]];

function uniform(count: number, color: string): Float32Array {
  const rgb = hexRgb(color);
  const colors = new Float32Array(3 * count);
  for (let i = 0; i < count; i += 1) colors.set(rgb, 3 * i);
  return colors;
}

function materials(numbers: readonly number[]): Float32Array {
  const out = new Float32Array(2 * numbers.length);
  numbers.forEach((z, i) => {
    const m = material(z);
    out.set([m.roughness, m.metalness], 2 * i);
  });
  return out;
}

/** How much the radii must grow for a typical atom to touch its nearest neighbor. */
export function touching(positions: Float32Array, radius: Float32Array): number {
  const count = radius.length;
  if (count < 2) return 1;
  const ratios: number[] = [];
  const step = Math.max(1, Math.floor(count / 64));
  for (let i = 0; i < count; i += step) {
    let nearest = Infinity;
    let pair = 1;
    for (let j = 0; j < count; j += 1) {
      if (i === j) continue;
      const d = Math.hypot(positions[3 * i]! - positions[3 * j]!, positions[3 * i + 1]! - positions[3 * j + 1]!, positions[3 * i + 2]! - positions[3 * j + 2]!);
      if (d < nearest) {
        nearest = d;
        pair = radius[i]! + radius[j]!;
      }
    }
    ratios.push(nearest / pair);
  }
  const median = ratios.sort((a, b) => a - b)[ratios.length >> 1]!;
  return median > 0 ? median : 1;
}

function molecule(
  atoms: readonly { z: number; position: Vec3 }[],
  perAngstrom: number,
  style: StageStyle,
  unit: string,
): Omit<Model, "field" | "key"> {
  const count = atoms.length;
  const positions = new Float32Array(3 * count);
  const radius = new Float32Array(count);
  const covalent = new Float32Array(count);
  const colors = new Float32Array(3 * count);
  atoms.forEach((a, i) => {
    const info = element(a.z);
    positions.set(a.position, 3 * i);
    covalent[i] = info.radius * perAngstrom;
    radius[i] = covalent[i]! * (style === "ball" ? BALL : 1);
    colors.set(hexRgb(info.color), 3 * i);
  });
  return {
    count, positions, radius, colors, unit, fill: 1,
    material: materials(atoms.map((a) => a.z)),
    ids: null,
    labels: atoms.map((a) => element(a.z).symbol),
    scalar: null, scalarName: null, box: null, edges: null,
    bonds: style === "ball" ? findBonds(positions, covalent) : NO_BONDS,
  };
}

/** `style` undefined takes the natural one: balls and bonds for molecules, spheres for particles. */
export function toModel(data: StageData, style?: StageStyle): Model {
  if (data.kind === "molecule") {
    const perAngstrom = data.unit === "bohr" ? BOHR_PER_ANGSTROM : 1;
    const model = molecule(data.atoms, perAngstrom, style ?? "ball", data.unit);
    return { ...model, field: null, key: `molecule:${model.labels?.join("")}` };
  }
  if (data.kind === "density" || (data.kind === "frame" && data.frame.header.kind === "density")) {
    let atoms: readonly { z: number; xyz_bohr: Vec3 }[];
    let field: NonNullable<Model["field"]> | null;
    if (data.kind === "density") {
      atoms = data.atoms;
      field = { grid: data.grid as unknown as Grid, values: data.field, signed: data.signed === true, iso: data.iso ?? null };
    } else {
      const { header, arrays } = data.frame;
      atoms = header.atoms ?? [];
      const values = arrays["density"];
      const shape = header.arrays.find((a) => a.name === "density")?.shape;
      const spacing = header.spacing ?? 1;
      const [hx, hy, hz] = typeof spacing === "number" ? [spacing, spacing, spacing] : spacing;
      field = values === undefined || shape === undefined || header.origin === undefined
        ? null
        : {
            grid: { origin: [...header.origin], axes: [[hx, 0, 0], [0, hy, 0], [0, 0, hz]], shape: [shape[0]!, shape[1]!, shape[2]!] },
            values, signed: false, iso: null,
          };
    }
    const model = molecule(atoms.map((a) => ({ z: a.z, position: a.xyz_bohr })), BOHR_PER_ANGSTROM, style ?? "ball", "bohr");
    return { ...model, field, key: `molecule:${model.labels?.join("")}` };
  }
  if (data.kind === "structure") {
    const count = data.atoms.length;
    const positions = new Float32Array(3 * count);
    const radius = new Float32Array(count);
    const colors = new Float32Array(3 * count);
    data.atoms.forEach((a, i) => {
      positions.set(a.position, 3 * i);
      radius[i] = a.radius;
      const z = atomicNumber(a.species);
      colors.set(hexRgb(z === 0 ? speciesColor(a.colorIndex) : element(z).color), 3 * i);
    });
    const [a, b, c] = data.cell ?? [];
    const box: Vec3 | null = a && b && c && a[1] === 0 && a[2] === 0 && b[0] === 0 && b[2] === 0 && c[0] === 0 && c[1] === 0
      ? [a[0], b[1], c[2]]
      : null;
    return {
      count, positions, radius, colors,
      fill: box === null ? 1 : touching(positions, radius),
      material: materials(data.atoms.map((a) => atomicNumber(a.species))),
      ids: data.atoms.map((x) => x.id),
      labels: data.atoms.map((x) => x.species),
      scalar: null, scalarName: null, box, edges: data.cell,
      bonds: NO_BONDS, field: null, unit: data.unit,
      free: data.wrapped === false, straight: data.minimumImage === false,
      key: `structure:${data.unit}:${count}:${box?.join()}`,
    };
  }
  const live = data.kind === "frame" ? data.frame : null;
  const positions = data.kind === "frame" ? (live?.arrays["positions"] ?? new Float32Array(0)) : Float32Array.from(data.positions);
  const count = positions.length / 3;
  const box = data.kind === "trajectory" ? data.cell : (live?.header.cell ?? null);
  const species = data.kind === "trajectory" ? data.species : undefined;
  const numbers = species?.map(atomicNumber);
  let colors = uniform(count, PARTICLE_COLOR);
  if (species !== undefined) {
    const names = [...new Set(species)];
    colors = new Float32Array(3 * count);
    species.forEach((s, i) => {
      const z = numbers![i]!;
      colors.set(hexRgb(z !== 0 ? element(z).color : names.length > 1 ? speciesColor(names.indexOf(s)) : PARTICLE_COLOR), 3 * i);
    });
  }
  return {
    count,
    positions,
    ids: null,
    labels: species ?? null,
    radius: new Float32Array(count).fill(PARTICLE_RADIUS),
    fill: PARTICLE_FILLED / PARTICLE_RADIUS,
    colors,
    material: materials(numbers ?? new Array<number>(count).fill(0)),
    scalar: (data.kind === "trajectory" ? data.scalar : live?.arrays["scalar"]) ?? null,
    ...(data.kind === "trajectory" && data.scalarRange !== undefined ? { scalarRange: data.scalarRange } : {}),
    scalarName: (data.kind === "trajectory" ? data.scalarName : live?.header.scalar_name) ?? null,
    box,
    edges: box === null ? null : edgesOf(box),
    bonds: NO_BONDS,
    field: null,
    unit: "σ",
    key: `particles:${count}:${box?.join()}`,
  };
}

/** Center and radius of what the camera has to show. */
export function extent(model: Model): { center: [number, number, number]; radius: number } {
  if (model.box !== null) {
    const [x, y, z] = model.box;
    return { center: [x / 2, y / 2, z / 2], radius: Math.hypot(x, y, z) / 2 };
  }
  const low = [Infinity, Infinity, Infinity];
  const high = [-Infinity, -Infinity, -Infinity];
  for (let i = 0; i < model.count; i += 1) {
    for (let d = 0; d < 3; d += 1) {
      const p = model.positions[3 * i + d]!;
      low[d] = Math.min(low[d]!, p - model.radius[i]!);
      high[d] = Math.max(high[d]!, p + model.radius[i]!);
    }
  }
  if (model.count === 0) return { center: [0, 0, 0], radius: 1 };
  const center: [number, number, number] = [(low[0]! + high[0]!) / 2, (low[1]! + high[1]!) / 2, (low[2]! + high[2]!) / 2];
  const half = Math.hypot(high[0]! - low[0]!, high[1]! - low[1]!, high[2]! - low[2]!) / 2;
  // A density reaches about 2 bohr beyond the outer nuclei.
  return { center, radius: model.unit === "bohr" ? half + 1.6 : half };
}

const CLOUD_BOHR = 1.9;

/** The points the camera must keep in view, each with the room around it. */
export function outline(model: Model): { points: Float32Array; pad: Float32Array } {
  if (model.box !== null) {
    // Wrapped atoms stay in the box, so its corners and one radius around them are enough.
    const points = new Float32Array(24);
    for (let bits = 0; bits < 8; bits += 1) {
      for (let d = 0; d < 3; d += 1) points[3 * bits + d] = ((bits >> d) & 1) * model.box[d]!;
    }
    const radius = model.radius.reduce((a, b) => Math.max(a, b), 0);
    return { points, pad: new Float32Array(8).fill(radius * 0.6) };
  }
  // A molecule gets the room its electron cloud takes, about 2 bohr beyond the outer nuclei, whether
  // or not one is shown yet: a small molecule is not blown up, and nothing jumps when the cloud arrives.
  const cloud = model.unit === "bohr" ? CLOUD_BOHR : model.unit === "angstrom" ? CLOUD_BOHR / BOHR_PER_ANGSTROM : 0;
  return { points: model.positions, pad: model.radius.map((r) => r + cloud) };
}
