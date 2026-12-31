/** Instanced geometry of the atoms, the bonds and the ribbons. */
import {
  CylinderGeometry, DynamicDrawUsage, InstancedBufferAttribute, InstancedBufferGeometry, PlaneGeometry, BufferAttribute,
  type BufferGeometry,
} from "three";

function instanced(base: BufferGeometry, count: number, attributes: Record<string, [Float32Array, number]>): InstancedBufferGeometry {
  const geometry = new InstancedBufferGeometry();
  geometry.setAttribute("position", base.getAttribute("position"));
  geometry.setIndex(base.getIndex());
  for (const [name, [array, size]] of Object.entries(attributes)) {
    geometry.setAttribute(name, new InstancedBufferAttribute(array, size).setUsage(DynamicDrawUsage));
  }
  geometry.instanceCount = count;
  return geometry;
}

/** Every atom in the open, until a crowd says otherwise. */
function openStart(count: number): Float32Array {
  const open = new Float32Array(4 * count);
  for (let i = 0; i < count; i += 1) open[4 * i + 3] = 1;
  return open;
}

export const sphereGeometry = (count: number, a: {
  positions: Float32Array; colors: Float32Array; radius: Float32Array; material: Float32Array;
}) => instanced(new PlaneGeometry(2, 2), count, {
  iPosition: [a.positions, 3], iColor: [a.colors, 3], iRadius: [a.radius, 1], iMaterial: [a.material, 2],
  iMark: [new Float32Array(count), 1], iOpen: [openStart(count), 4], iMotion: [new Float32Array(3 * count), 3],
});

/** A lathe blank: `position.y` runs from 0 at the first atom to 1 at the second, x and z go round. */
export function bondGeometry(count: number, attributes: Record<string, [Float32Array, number]>): InstancedBufferGeometry {
  const tube = new CylinderGeometry(1, 1, 1, 24, 28, true);
  tube.translate(0, 0.5, 0);
  return instanced(tube, count, attributes);
}

/** A quad per line: `position.x` is the side (-1, 1), `position.y` the end (0, 1). */
export function ribbonGeometry(count: number): InstancedBufferGeometry {
  const quad = new PlaneGeometry(2, 1);
  const corners = quad.getAttribute("position").array.slice() as Float32Array;
  for (let i = 0; i < 4; i += 1) corners[3 * i + 1]! += 0.5;
  quad.setAttribute("position", new BufferAttribute(corners, 3));
  return instanced(quad, count, {
    iStart: [new Float32Array(3 * count), 3], iEnd: [new Float32Array(3 * count), 3], iAlpha: [new Float32Array(2 * count), 2],
  });
}
