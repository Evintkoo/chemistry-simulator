import { useEffect, useRef } from "react";
import { createMeshClient } from "../fields/meshClient.ts";
import type { Surface } from "./engine.ts";
import type { Model } from "./model.ts";
import { gradientNormals, refine, surfaceLevels } from "./surfaces.ts";

type Field = NonNullable<Model["field"]>;
type Client = ReturnType<typeof createMeshClient>;

/** Larger grids are smooth enough as they are. */
const REFINE_UP_TO = 48;

/** One worker per surface level, so the two levels are meshed at the same time. `smooth` costs about twice as long. */
async function mesh(clients: readonly Client[], field: Field, signal: AbortSignal, smooth: boolean): Promise<Surface[]> {
  const fine = smooth && Math.max(...field.grid.shape) <= REFINE_UP_TO ? refine(field.values, field.grid) : null;
  const grid = fine?.grid ?? field.grid;
  const values = fine?.values ?? (field.values instanceof Float64Array ? field.values : Float64Array.from(field.values));
  const negated = field.signed ? values.map((v) => -v) : values;
  const surfaces = await Promise.all(surfaceLevels(field.signed, field.iso).map(async (level, i) => {
    const result = await clients[i % clients.length]!.mesh({ kind: "isosurface", field: level.negate ? negated : values, grid, iso: level.iso }, signal);
    return result.ok && "indices" in result.value
      ? { mesh: gradientNormals(result.value, values, grid, level.negate), color: level.color, opacity: level.opacity }
      : null;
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
  const worker = useRef<{ clients: readonly Client[]; abort: AbortController } | null>(null);
  const next = useRef<Field | null>(null);
  const busy = useRef(false);
  const target = useRef(apply);
  target.current = apply;
  const shown = useRef<Field | null>(null);

  useEffect(() => () => {
    worker.current?.abort.abort();
    worker.current?.clients.forEach((c) => c.dispose());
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
    const spawn = () => createMeshClient(new Worker(new URL("../fields/mesh.worker.ts", import.meta.url), { type: "module" }));
    worker.current ??= { clients: [spawn(), spawn()], abort: new AbortController() };
    const { clients, abort } = worker.current;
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
          const surfaces = await mesh(clients, current, abort.signal, t === 1 && next.current === to);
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
