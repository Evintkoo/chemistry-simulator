/** Distance from the centre of a box at which a camera looking along z sees all of it. */
export function fitDistance(half: readonly [number, number, number], verticalFov: number, aspect: number): number {
  const t = Math.tan((verticalFov * Math.PI) / 360);
  return half[2] + Math.max(half[1] / t, half[0] / (t * aspect));
}
