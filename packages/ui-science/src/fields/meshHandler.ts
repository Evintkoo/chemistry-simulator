import type { Mesh } from "@bstudio/contracts";
import { type Grid, isosurface, signedLobes } from "./marchingTetrahedra.ts";

export type MeshRequest = { kind: "isosurface" | "signed"; field: Float64Array; grid: Grid; iso: number };

const buffers = (m: Mesh) => [m.positions.buffer, m.normals.buffer, m.indices.buffer] as Transferable[];

export function createMeshHandler(post: (m: unknown, transfer?: Transferable[]) => void): (e: MessageEvent) => void {
  return (e) => {
    const { id, req } = e.data as { id: number; req: MeshRequest };
    if (req.kind === "signed") {
      const result = signedLobes(req.field, req.grid, req.iso);
      post({ id, result }, result.ok ? [...buffers(result.value.positive), ...buffers(result.value.negative)] : []);
    } else {
      const result = isosurface(req.field, req.grid, req.iso);
      post({ id, result }, result.ok ? buffers(result.value) : []);
    }
  };
}
