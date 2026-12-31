import type { Column, SeriesTable } from "@bstudio/contracts";
import { unitLabel } from "./units.ts";

const AXES: Record<string, string> = { step: "Step", move: "Move" };
const column = (id: string, values: Float64Array): Column => ({ id, label: AXES[id] ?? id, unit: unitLabel(id), values });

/** `rows` is the flat [rows, columns] thermo array; the first column (`step` or `move`) is the x axis. */
export function thermoTable(columns: readonly string[], rows: Float64Array): SeriesTable {
  const width = columns.length;
  const count = width === 0 ? 0 : rows.length / width;
  const [x, ...y] = columns.map((id, at) => column(id, Float64Array.from({ length: count }, (_, row) => rows[row * width + at]!)));
  if (x === undefined) throw new Error("thermo table needs columns");
  return { x, y };
}

/** Non-finite values in each column; they are drawn as gaps. */
export function invalidCount(t: SeriesTable): Record<string, number> {
  return Object.fromEntries([t.x, ...t.y].map((c) => [
    c.id,
    Array.from(c.values as ArrayLike<number | null>).filter((v) => v === null || !Number.isFinite(v)).length,
  ]));
}
