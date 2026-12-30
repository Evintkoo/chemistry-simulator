import type { Mesh } from "@bstudio/contracts";
import type { Result } from "@bstudio/domain-core";

type Vec = [number, number, number];
/** `axes` are the step vectors in bohr; the field is indexed (i*ny+j)*nz+k. */
export type Grid = { origin: Vec; axes: [Vec, Vec, Vec]; shape: Vec };
export type MeshError = "shape" | "non_finite" | "too_large";

// Cube corners are numbered by bits: x = 1, y = 2, z = 4. The six tetrahedra share the diagonal 0-7,
// and every cell is split the same way, so neighbouring faces match.
const TETRAHEDRA = [[0, 1, 3, 7], [0, 1, 5, 7], [0, 2, 3, 7], [0, 2, 6, 7], [0, 4, 5, 7], [0, 4, 6, 7]] as const;

type Edge = readonly [number, number];

export function isosurface(field: Float64Array, grid: Grid, iso: number, maxTriangles = 4_000_000): Result<Mesh, MeshError> {
  const [nx, ny, nz] = grid.shape;
  if (!grid.shape.every((n) => Number.isInteger(n) && n > 0) || field.length !== nx * ny * nz) return { ok: false, error: "shape" };
  if (!Number.isFinite(iso) || !field.every(Number.isFinite)) return { ok: false, error: "non_finite" };

  const count = field.length;
  const offsets = Array.from({ length: 8 }, (_, c) => (c & 1) * ny * nz + ((c >> 1) & 1) * nz + ((c >> 2) & 1));
  const positions: number[] = [];
  const indices: number[] = [];
  const welded = new Map<number, number>();

  const point = (p: number): Vec => {
    const i = Math.floor(p / (ny * nz));
    const j = Math.floor(p / nz) % ny;
    const k = p % nz;
    const [a, b, c] = grid.axes;
    return [0, 1, 2].map((d) => grid.origin[d]! + i * a[d]! + j * b[d]! + k * c[d]!) as Vec;
  };
  const vertex = ([p, q]: Edge): number => {
    const low = Math.min(p, q);
    const high = Math.max(p, q);
    const key = low * count + high;
    let index = welded.get(key);
    if (index === undefined) {
      const t = (iso - field[low]!) / (field[high]! - field[low]!);
      const from = point(low);
      const to = point(high);
      index = positions.length / 3;
      positions.push(from[0] + t * (to[0] - from[0]), from[1] + t * (to[1] - from[1]), from[2] + t * (to[2] - from[2]));
      welded.set(key, index);
    }
    return index;
  };

  // Orientation is decided on the edge midpoints: they give the same sense as the real vertices,
  // and never a triangle of zero area.
  const triangle = (edges: [Edge, Edge, Edge], outward: Vec) => {
    const [a, b, c] = edges.map(([p, q]) => {
      const u = point(p);
      const v = point(q);
      return [(u[0] + v[0]) / 2, (u[1] + v[1]) / 2, (u[2] + v[2]) / 2] as Vec;
    }) as [Vec, Vec, Vec];
    const normal = cross(a, b, c);
    const flip = normal[0] * outward[0] + normal[1] * outward[1] + normal[2] * outward[2] < 0;
    const [i, j, k] = edges.map(vertex) as [number, number, number];
    indices.push(i, flip ? k : j, flip ? j : k);
  };

  for (let x = 0; x < nx - 1; x += 1) {
    for (let y = 0; y < ny - 1; y += 1) {
      for (let z = 0; z < nz - 1; z += 1) {
        const base = (x * ny + y) * nz + z;
        let above = 0;
        for (const offset of offsets) if (field[base + offset]! >= iso) above += 1;
        if (above === 0 || above === 8) continue;
        for (const tetrahedron of TETRAHEDRA) {
          const corners = tetrahedron.map((c) => base + offsets[c]!);
          const inside = corners.filter((p) => field[p]! >= iso);
          if (inside.length === 0 || inside.length === 4) continue;
          const outside = corners.filter((p) => field[p]! < iso);
          const from = centroid(inside.map(point));
          const to = centroid(outside.map(point));
          const outward: Vec = [to[0] - from[0], to[1] - from[1], to[2] - from[2]];
          if (inside.length === 2) {
            const [a, b] = inside as [number, number];
            const [c, d] = outside as [number, number];
            triangle([[a, c], [a, d], [b, d]], outward);
            triangle([[a, c], [b, d], [b, c]], outward);
          } else {
            const [lone, others] = inside.length === 1 ? [inside[0]!, outside] : [outside[0]!, inside];
            const [b, c, d] = others as [number, number, number];
            triangle([[lone, b], [lone, c], [lone, d]], outward);
          }
          if (indices.length / 3 > maxTriangles) return { ok: false, error: "too_large" };
        }
      }
    }
  }
  const vertices = Float32Array.from(positions);
  const triangles = Uint32Array.from(indices);
  return { ok: true, value: { positions: vertices, normals: vertexNormals(vertices, triangles), indices: triangles } };
}

/** Both phases of a signed field such as an orbital. `iso` is positive. */
export function signedLobes(
  field: Float64Array,
  grid: Grid,
  iso: number,
  maxTriangles?: number,
): Result<{ positive: Mesh; negative: Mesh }, MeshError> {
  const positive = isosurface(field, grid, iso, maxTriangles);
  if (!positive.ok) return positive;
  const negative = isosurface(field.map((v) => -v), grid, iso, maxTriangles);
  if (!negative.ok) return negative;
  return { ok: true, value: { positive: positive.value, negative: negative.value } };
}

function cross(a: Vec, b: Vec, c: Vec): Vec {
  const u: Vec = [b[0] - a[0], b[1] - a[1], b[2] - a[2]];
  const v: Vec = [c[0] - a[0], c[1] - a[1], c[2] - a[2]];
  return [u[1] * v[2] - u[2] * v[1], u[2] * v[0] - u[0] * v[2], u[0] * v[1] - u[1] * v[0]];
}

function centroid(points: readonly Vec[]): Vec {
  return [0, 1, 2].map((d) => points.reduce((sum, p) => sum + p[d]!, 0) / points.length) as Vec;
}

/** Area-weighted: the cross product's length is twice the triangle's area. */
function vertexNormals(positions: Float32Array, indices: Uint32Array): Float32Array {
  const normals = new Float64Array(positions.length);
  const at = (i: number): Vec => [positions[3 * i]!, positions[3 * i + 1]!, positions[3 * i + 2]!];
  for (let t = 0; t < indices.length; t += 3) {
    const corners = [indices[t]!, indices[t + 1]!, indices[t + 2]!] as const;
    const n = cross(at(corners[0]), at(corners[1]), at(corners[2]));
    for (const i of corners) for (let d = 0; d < 3; d += 1) normals[3 * i + d]! += n[d]!;
  }
  for (let i = 0; i < normals.length; i += 3) {
    const length = Math.hypot(normals[i]!, normals[i + 1]!, normals[i + 2]!) || 1;
    for (let d = 0; d < 3; d += 1) normals[i + d]! /= length;
  }
  return Float32Array.from(normals);
}
