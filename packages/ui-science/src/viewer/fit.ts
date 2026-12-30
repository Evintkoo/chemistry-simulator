/** Distance from the centre of a box at which a camera looking along z sees all of it. */
export function fitDistance(half: readonly [number, number, number], verticalFov: number, aspect: number): number {
  const t = Math.tan((verticalFov * Math.PI) / 360);
  return half[2] + Math.max(half[1] / t, half[0] / (t * aspect));
}

/** Which axis the camera looks along first, and the box as it then appears: width, height, depth. */
export function viewOf(half: readonly [number, number, number]): { along: "x" | "z"; half: [number, number, number] } {
  const [x, y, z] = half;
  // A molecule drawn along z would otherwise show one atom in front of the others.
  return z > x * 1.01 ? { along: "x", half: [z, y, x] } : { along: "z", half: [x, y, z] };
}
