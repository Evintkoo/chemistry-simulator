// A stored [rows, columns] array as columns; the first one (step, move or iteration) is the x axis.
import type { Column, SeriesTable } from "@bstudio/contracts";

export function storedTable(columns: readonly string[], rows: Float64Array): SeriesTable {
  const width = columns.length;
  const count = width === 0 ? 0 : rows.length / width;
  const [x, ...y] = columns.map((id, at): Column =>
    ({ id, label: id, unit: "", values: Float64Array.from({ length: count }, (_, row) => rows[row * width + at]!) }));
  if (x === undefined) throw new Error("a stored table needs columns");
  return { x, y };
}
