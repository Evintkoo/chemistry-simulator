import { useEffect, useRef } from "react";
import { createMeshClient } from "../fields/meshClient.ts";
import type { Surface } from "./engine.ts";
import type { Model } from "./model.ts";
import { gradientNormals, surfaceLevels } from "./surfaces.ts";

type Field = NonNullable<Model["field"]>;
type Client = ReturnType<typeof createMeshClient>;

async function mesh(client: Client, field: Field, signal: AbortSignal): Promise<Surface[]> {
  const values = field.values instanceof Float64Array ? field.values : Float64Array.from(field.values);
  const negated = field.signed ? values.map((v) => -v) : values;
  const surfaces = await Promise.all(surfaceLevels(field.signed, field.iso).map(async (level) => {
    const result = await client.mesh({ kind: "isosurface", field: level.negate ? negated : values, grid: field.grid, iso: level.iso }, signal);
    return result.ok && "indices" in result.value ? { mesh: gradientNormals(result.value, values, field.grid, level.negate), color: level.color, opacity: level.opacity } : null;
  }));
  return surfaces.filter((s) => s !== null);
}

/**
 * Meshes the field in a worker and hands the surfaces on. While one field is being meshed only the
 * newest later one is kept, so a fast calculation never builds a queue.
 */
export function useSurfaces(field: Field | null, apply: ((surfaces: readonly Surface[]) => void) | null): void {
  const worker = useRef<{ client: Client; abort: AbortController } | null>(null);
  const next = useRef<Field | null>(null);
  const busy = useRef(false);
  const target = useRef(apply);
  target.current = apply;

  useEffect(() => () => {
    worker.current?.abort.abort();
    worker.current?.client.dispose();
    worker.current = null;
    busy.current = false;
  }, []);

  useEffect(() => {
    next.current = field;
    if (field === null) {
      target.current?.([]);
      return;
    }
    if (busy.current || apply === null) return;
    worker.current ??= {
      client: createMeshClient(new Worker(new URL("../fields/mesh.worker.ts", import.meta.url), { type: "module" })),
      abort: new AbortController(),
    };
    const { client, abort } = worker.current;
    const run = async () => {
      busy.current = true;
      let done: Field | null = null;
      while (next.current !== null && next.current !== done) {
        done = next.current;
        const surfaces = await mesh(client, done, abort.signal);
        if (next.current !== null) target.current?.(surfaces);
      }
      busy.current = false;
    };
    run().catch(() => {
      // Aborted or disposed: nothing to show.
      busy.current = false;
    });
  }, [field, apply]);
}
