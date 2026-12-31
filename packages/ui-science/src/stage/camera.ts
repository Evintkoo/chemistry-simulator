/** An orbit camera as plain numbers, shared by the 3D renderer, the 2D fallback and picking. */
import type { Vec3 } from "./types.ts";

export type Camera = { yaw: number; pitch: number; distance: number; target: [number, number, number] };

export const FOV = 32;
const TAN = Math.tan((FOV * Math.PI) / 360);
const MAX_PITCH = 1.45;

const YAW = 0.6;
const PITCH = 0.32;
/** Share of the half width and half height a fitted view may use; the legend and tools sit at the bottom. */
const FILL_X = 0.9;
const FILL_Y = 0.84;

/**
 * A three-quarter view that keeps every point, with `pad` around it, inside the picture.
 * It holds for every turn about the vertical axis, so the idle orbit never cuts anything off.
 * `fill` above 1 goes closer, for round subjects whose padding leaves room of its own.
 */
export function fitCamera(center: Vec3, points: ArrayLike<number>, pad: ArrayLike<number>, aspect: number, fill = 1): Camera {
  const camera: Camera = { yaw: YAW, pitch: PITCH, distance: 1, target: [center[0], center[1], center[2]] };
  let distance = 0;
  for (let turn = 0; turn < 24; turn += 1) {
    const { right, up, back } = basis({ ...camera, yaw: YAW + (turn * Math.PI) / 12 });
    for (let i = 0; i < pad.length; i += 1) {
      const x = points[3 * i]! - center[0];
      const y = points[3 * i + 1]! - center[1];
      const z = points[3 * i + 2]! - center[2];
      const near = x * back[0] + y * back[1] + z * back[2];
      const across = Math.abs(x * right[0] + y * right[1] + z * right[2]) + pad[i]!;
      const high = Math.abs(x * up[0] + y * up[1] + z * up[2]) + pad[i]!;
      distance = Math.max(distance, near + across / (TAN * aspect * FILL_X * fill), near + high / (TAN * FILL_Y * fill));
    }
  }
  camera.distance = distance > 0 ? distance : 10;
  return camera;
}

/** Pixels along the edges of the view that panels lie over: the bottom, and each of the two sides. */
export type Insets = { readonly bottom: number; readonly side: number };

/** `fitCamera` for a view `width` x `height`, keeping the subject clear of the panels. */
export function fitClear(
  center: Vec3, points: ArrayLike<number>, pad: ArrayLike<number>, width: number, height: number, fill: number, insets: Insets,
): Camera {
  const open = Math.max(height - insets.bottom, height / 2);
  const camera = fitCamera(center, points, pad, Math.max(width - 2 * insets.side, width / 2) / open, fill);
  camera.distance *= height / open;
  // Aim below the subject, straight down, so that turning does not move it about.
  camera.target[1] -= ((height - open) / height) * TAN * camera.distance / Math.cos(camera.pitch);
  return camera;
}

export function rotate(c: Camera, yaw: number, pitch: number): void {
  c.yaw += yaw;
  c.pitch = Math.min(Math.max(c.pitch + pitch, -MAX_PITCH), MAX_PITCH);
}

export function zoom(c: Camera, factor: number, fitted: number): void {
  c.distance = Math.min(Math.max(c.distance * factor, fitted * 0.12), fitted * 4);
}

export type Basis = { eye: Vec3; right: Vec3; up: Vec3; back: Vec3 };

export function basis(c: Camera): Basis {
  const cp = Math.cos(c.pitch);
  const back: Vec3 = [cp * Math.sin(c.yaw), Math.sin(c.pitch), cp * Math.cos(c.yaw)];
  const right: Vec3 = [Math.cos(c.yaw), 0, -Math.sin(c.yaw)];
  const up: Vec3 = [
    back[1] * right[2] - back[2] * right[1],
    back[2] * right[0] - back[0] * right[2],
    back[0] * right[1] - back[1] * right[0],
  ];
  const eye: Vec3 = [
    c.target[0] + back[0] * c.distance,
    c.target[1] + back[1] * c.distance,
    c.target[2] + back[2] * c.distance,
  ];
  return { eye, right, up, back };
}

/** Moves the target in the screen plane by pixels of a view `height` high. */
export function pan(c: Camera, dx: number, dy: number, height: number): void {
  const { right, up } = basis(c);
  const scale = (2 * TAN * c.distance) / height;
  for (let d = 0; d < 3; d += 1) c.target[d] = c.target[d]! - right[d]! * dx * scale + up[d]! * dy * scale;
}

const dot = (a: Vec3, x: number, y: number, z: number) => a[0] * x + a[1] * y + a[2] * z;

/** Pixel position of a point, its depth, and the pixels per length unit there. */
export function project(b: Basis, width: number, height: number, x: number, y: number, z: number) {
  const dx = x - b.eye[0];
  const dy = y - b.eye[1];
  const dz = z - b.eye[2];
  const depth = -dot(b.back, dx, dy, dz);
  const scale = height / (2 * TAN * depth);
  return { x: width / 2 + dot(b.right, dx, dy, dz) * scale, y: height / 2 - dot(b.up, dx, dy, dz) * scale, depth, scale };
}

/** The unit ray from the eye through a pixel. */
export function ray(b: Basis, width: number, height: number, px: number, py: number): Vec3 {
  const sx = ((px - width / 2) * 2 * TAN) / height;
  const sy = ((height / 2 - py) * 2 * TAN) / height;
  const d = [0, 1, 2].map((i) => b.right[i]! * sx + b.up[i]! * sy - b.back[i]!);
  const length = Math.hypot(d[0]!, d[1]!, d[2]!);
  return [d[0]! / length, d[1]! / length, d[2]! / length];
}
