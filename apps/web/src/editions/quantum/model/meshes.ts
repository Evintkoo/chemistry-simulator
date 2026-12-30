// Surfaces of a field: what the mesh worker returned, in the form the viewport takes.
import type { Mesh } from "@bstudio/contracts";
import type { Result } from "@bstudio/domain-core";
import { densityColor, orbitalColors } from "@bstudio/design-tokens";
import type { MeshRequest, createMeshClient } from "@bstudio/ui-science";
import type { ClientLog } from "@bstudio/web-client";

export type MeshFailure = "shape" | "non_finite" | "too_large";
export type Surface = { id: string; mesh: Mesh; color: string; label: string };
export type MeshError = { kind: "error"; code: string; message: string };
export type SurfaceState = { kind: "loading" } | { kind: "ready"; surfaces: readonly Surface[] } | MeshError;
export type FieldMeshes = { kind: "density"; mesh: Mesh } | { kind: "lobes"; positive: Mesh; negative: Mesh } | MeshError;

const MESSAGES: Record<MeshFailure, string> = {
  shape: "The field does not have the size of its grid.",
  non_finite: "The field or the isovalue is not a finite number.",
  too_large: "This surface has too many triangles. Raise the isovalue or use a coarser grid.",
};

export function meshState(r: Result<Mesh, MeshFailure>): { kind: "ready"; mesh: Mesh } | MeshError {
  return r.ok ? { kind: "ready", mesh: r.value } : { kind: "error", code: r.error, message: MESSAGES[r.error] };
}

export function lobeMeshes(m: { positive: Mesh; negative: Mesh }, theme: "light" | "dark"): (Surface & { id: "+" | "-" })[] {
  const colors = orbitalColors(theme);
  return [
    { id: "+", mesh: m.positive, color: colors.positive, label: "+" },
    { id: "-", mesh: m.negative, color: colors.negative, label: "-" },
  ];
}

/** The surfaces to draw; an empty one is left out. */
export function surfaces(m: Exclude<FieldMeshes, MeshError>, theme: "light" | "dark"): Surface[] {
  const all = m.kind === "lobes" ? lobeMeshes(m, theme) : [{ id: "density", mesh: m.mesh, color: densityColor(theme), label: "Density" }];
  return all.filter((s) => s.mesh.indices.length > 0);
}

export function meshBounds(m: Mesh): { min: [number, number, number]; max: [number, number, number] } {
  const min: [number, number, number] = [Infinity, Infinity, Infinity];
  const max: [number, number, number] = [-Infinity, -Infinity, -Infinity];
  for (let i = 0; i < m.positions.length; i += 1) {
    const d = i % 3;
    min[d] = Math.min(min[d]!, m.positions[i]!);
    max[d] = Math.max(max[d]!, m.positions[i]!);
  }
  return { min, max };
}

/** Each call aborts the signal it returned before, so only the newest isovalue is computed for. */
export function replacer(): () => AbortSignal {
  let current: AbortController | undefined;
  return () => {
    current?.abort();
    current = new AbortController();
    return current.signal;
  };
}

/** Meshes a field off the main thread; a refusal is logged and returned, never drawn. */
export async function computeMeshes(
  client: Pick<ReturnType<typeof createMeshClient>, "mesh">,
  log: ClientLog,
  attemptId: string,
  request: MeshRequest,
  signal: AbortSignal,
): Promise<FieldMeshes> {
  const r = await client.mesh(request, signal);
  if (!r.ok) {
    log.info("client_mesh_failed", { code: r.error, attemptId });
    return { kind: "error", code: r.error, message: MESSAGES[r.error] };
  }
  return "positive" in r.value ? { kind: "lobes", ...r.value } : { kind: "density", mesh: r.value };
}

/** What the surface panel shows for the mesh query. */
export function surfaceState(meshes: FieldMeshes | undefined, failed: boolean, theme: "light" | "dark"): SurfaceState {
  if (failed) return { kind: "error", code: "unavailable", message: "The surface could not be computed." };
  if (meshes === undefined) return { kind: "loading" };
  return meshes.kind === "error" ? meshes : { kind: "ready", surfaces: surfaces(meshes, theme) };
}
