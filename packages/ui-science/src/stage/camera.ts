/** An orbit camera as plain numbers, shared by the 3D renderer, the 2D fallback and picking. */
import type { Vec3 } from "./types.ts";

export type Camera = { yaw: number; pitch: number; distance: number; target: [number, number, number] };

export const FOV = 32;
const TAN = Math.tan((FOV * Math.PI) / 360);
const MAX_PITCH = 1.45;

/** A three-quarter view that shows a sphere of `radius` around `center`. */
export function fitCamera(center: Vec3, radius: number, aspect: number): Camera {
  const distance = (radius / TAN) * Math.max(1, 1 / aspect);
  return { yaw: 0.6, pitch: 0.32, distance, target: [center[0], center[1], center[2]] };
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
