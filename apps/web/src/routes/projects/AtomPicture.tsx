// A small still picture of the atoms themselves: flat circles, so that a list needs no drawing context per row.
import { memo } from "react";
import type { CanonicalStructure, QuantumStructure } from "@bstudio/contracts";
import { toModel } from "../../../../../packages/ui-science/src/stage/model.ts";
import { structureData } from "../../features/projects/model/examples.ts";

export type Structure = CanonicalStructure | QuantumStructure;

const WIDTH = 72;
const HEIGHT = 48;
const [YAW, PITCH] = [0.5, 0.35];

/** Screen position and depth of a point, seen a little from the side and from above. */
function turn(x: number, y: number, z: number): readonly [number, number, number] {
  const across = x * Math.cos(YAW) - z * Math.sin(YAW);
  const toward = x * Math.sin(YAW) + z * Math.cos(YAW);
  return [across, -(y * Math.cos(PITCH) - toward * Math.sin(PITCH)), toward * Math.cos(PITCH) + y * Math.sin(PITCH)];
}

const rgb = (colors: Float32Array, i: number, light: number) =>
  `rgb(${[0, 1, 2].map((d) => Math.round(Math.min(1, colors[3 * i + d]! * light) * 255)).join(",")})`;

function drawing(structure: Structure) {
  const model = toModel(structureData(structure));
  const box = model.box;
  // Hundreds of atoms in a list picture blur into one block. A box shows its front layer, seen face on: how tightly
  // the atoms sit is what tells a crystal, a liquid and a gas apart. A molecule shows every atom, turned a little.
  const atoms = Array.from({ length: model.count }, (_, i) => i)
    .filter((i) => !box || model.positions[3 * i + 2]! < box[2] / 8)
    .map((i) => {
      const [px, py, pz] = [model.positions[3 * i]!, model.positions[3 * i + 1]!, model.positions[3 * i + 2]!];
      const [x, y, depth] = box ? [px, -py, pz] : turn(px, py, pz);
      // Half the closest distance of the potential for particles; balls a little larger than on the stage.
      return { i, x, y, depth, radius: box ? 0.55 : model.radius[i]! * 1.6 };
    });
  const corners = box
    ? ([[0, 0], [box[0], -box[1]]] as const)
    : atoms.flatMap((a) => [[a.x - a.radius, a.y - a.radius], [a.x + a.radius, a.y + a.radius]] as const);
  const xs = corners.map((c) => c[0]);
  const ys = corners.map((c) => c[1]);
  const [left, right, top, bottom] = [Math.min(...xs), Math.max(...xs), Math.min(...ys), Math.max(...ys)];
  // What has no box is a molecule, whose unit is the bohr.
  const least = box ? 0 : 3;
  const scale = Math.min((WIDTH - 8) / Math.max(right - left, least * 1.4), (HEIGHT - 6) / Math.max(bottom - top, least));
  const at = (x: number, y: number) => [WIDTH / 2 + (x - (left + right) / 2) * scale, HEIGHT / 2 + (y - (top + bottom) / 2) * scale] as const;
  const near = Math.max(...atoms.map((a) => a.depth));
  const far = Math.min(...atoms.map((a) => a.depth));
  const placed = new Map(atoms.map((a) => {
    const [x, y] = at(a.x, a.y);
    return [a.i, { x, y, r: a.radius * scale, fill: rgb(model.colors, a.i, near === far ? 1 : 0.55 + (0.45 * (a.depth - far)) / (near - far)) }] as const;
  }));
  return {
    frame: box ? ([at(left, top), at(right, bottom)] as const) : null,
    bonds: Array.from({ length: model.bonds.length / 2 }, (_, b) => [placed.get(model.bonds[2 * b]!)!, placed.get(model.bonds[2 * b + 1]!)!] as const),
    atoms: [...atoms].sort((a, b) => a.depth - b.depth).map((a) => placed.get(a.i)!),
  };
}

/** The atoms of `structure`; a plain ring while they are not known, never a stand-in molecule. */
export const AtomPicture = memo(function AtomPicture({ structure, label }: { readonly structure: Structure | undefined; readonly label: string }) {
  if (structure === undefined) {
    return (
      <svg viewBox={`0 0 ${WIDTH} ${HEIGHT}`} role="img" aria-label={`${label}, no picture`}>
        <circle cx={WIDTH / 2} cy={HEIGHT / 2} r="11" fill="none" stroke="#6c7b96" strokeWidth="2" strokeDasharray="4 3" />
      </svg>
    );
  }
  const d = drawing(structure);
  return (
    <svg viewBox={`0 0 ${WIDTH} ${HEIGHT}`} role="img" aria-label={label}>
      {d.frame && (
        <rect x={d.frame[0][0]} y={d.frame[0][1]} width={d.frame[1][0] - d.frame[0][0]} height={d.frame[1][1] - d.frame[0][1]} fill="none" stroke="#4a5870" strokeWidth="0.7" />
      )}
      {d.bonds.map(([a, b], i) => (
        <line key={i} x1={a.x} y1={a.y} x2={b.x} y2={b.y} stroke="#9daac0" strokeWidth="2.5" />
      ))}
      {d.atoms.map((a, i) => (
        <circle key={i} cx={a.x} cy={a.y} r={Math.max(a.r, 0.8)} fill={a.fill} />
      ))}
    </svg>
  );
});
