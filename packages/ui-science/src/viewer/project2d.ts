export type Plane = "xy" | "xz" | "yz";

export function project(position: readonly [number, number, number], plane: Plane): [number, number] {
  const [x, y, z] = position;
  return plane === "xy" ? [x, y] : plane === "xz" ? [x, z] : [y, z];
}
