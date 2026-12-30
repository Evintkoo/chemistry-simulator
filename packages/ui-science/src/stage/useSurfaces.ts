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

/** How long the cloud takes to take its next shape. */
const MORPH_MS = 450;

/** Both fields on the same grid, so that one can turn into the other. */
export function sameGrid(a: Field, b: Field): boolean {
  return a.signed === b.signed && a.values.length === b.values.length && JSON.stringify(a.grid) === JSON.stringify(b.grid);
}

export function blend(a: ArrayLike<number>, b: ArrayLike<number>, t: number): Float64Array {
  const out = new Float64Array(b.length);
  for (let i = 0; i < out.length; i += 1) out[i] = a[i]! + (b[i]! - a[i]!) * t;
  return out;
}

/**
 * Meshes the field in a worker and hands the surfaces on. A new field on the same grid is reached
 * through blends of the two, as many as the worker manages. Only the newest field is kept.
 */
export function useSurfaces(field: Field | null, apply: ((surfaces: readonly Surface[]) => void) | null): void {
  const worker = useRef<{ client: Client; abort: AbortController } | null>(null);
  const next = useRef<Field | null>(null);
  const busy = useRef(false);
  const target = useRef(apply);
  target.current = apply;
  const shown = useRef<Field | null>(null);

  useEffect(() => () => {
    worker.current?.abort.abort();
    worker.current?.client.dispose();
    worker.current = null;
    busy.current = false;
  }, []);

  useEffect(() => {
    next.current = field;
    if (field === null) {
      shown.current = null;
      target.current?.([]);
      return;
    }
    if (busy.current || apply === null) return;
    worker.current ??= {
      client: createMeshClient(new Worker(new URL("../fields/mesh.worker.ts", import.meta.url), { type: "module" })),
      abort: new AbortController(),
    };
    const { client, abort } = worker.current;
    const calm = matchMedia("(prefers-reduced-motion: reduce)").matches;
    const run = async () => {
      busy.current = true;
      let done: Field | null = null;
      while (next.current !== null && next.current !== done) {
        const to: Field = (done = next.current);
        const from = shown.current;
        const morph = !calm && from !== null && sameGrid(from, to);
        const start = performance.now();
        for (let t = morph ? 0 : 1; ; ) {
          if (morph) t = Math.min((performance.now() - start) / MORPH_MS, 1);
          const current: Field = t === 1 ? to : { ...to, values: blend(from!.values, to.values, t) };
          const surfaces = await mesh(client, current, abort.signal);
          if (next.current === null) break;
          shown.current = current;
          target.current?.(surfaces);
          // A newer field takes over from the blend on screen.
          if (t === 1 || next.current !== to) break;
        }
      }
      busy.current = false;
    };
    run().catch(() => {
      // Aborted or disposed: nothing to show.
      busy.current = false;
    });
  }, [field, apply]);
}
