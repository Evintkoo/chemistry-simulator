import type { ResultsTableProps } from "@bstudio/contracts";
import { Button, formatNumber, useNumberFormat } from "@bstudio/ui";
import { tableFeatures, useTable } from "@tanstack/react-table";
import { useVirtualizer } from "@tanstack/react-virtual";
import { useMemo, useRef } from "react";
import { columnHeader, toCsv } from "../units/csv.ts";
import { titleWithValidity } from "../units/quantity.ts";

const features = tableFeatures({});
const ROW_HEIGHT = 32;
const cellStyle = { height: ROW_HEIGHT, padding: "0 8px", textAlign: "right", borderBottom: "1px solid var(--border)" } as const;

export function ResultsTable(p: ResultsTableProps) {
  const format = useNumberFormat();
  const scroller = useRef<HTMLDivElement>(null);
  const data = useMemo(() => Array.from({ length: p.table.x.values.length }, (_, row) => ({ row })), [p.table]);
  const columns = useMemo(
    () => [p.table.x, ...p.table.y].map((column) => ({
      id: column.id,
      header: columnHeader(column),
      accessorFn: ({ row }: { row: number }): number | null => column.values[row] ?? null,
    })),
    [p.table],
  );
  const table = useTable({ features, columns, data });
  const rows = table.getRowModel().rows;
  const virtual = useVirtualizer({
    count: rows.length,
    getScrollElement: () => scroller.current,
    estimateSize: () => ROW_HEIGHT,
    overscan: 8,
    initialRect: { width: 0, height: 320 },
  });
  const items = virtual.getVirtualItems();
  const before = items[0]?.start ?? 0;
  const after = virtual.getTotalSize() - (items.at(-1)?.end ?? 0);

  return (
    <div>
      <div ref={scroller} tabIndex={0} role="group" aria-label={p.caption} style={{ maxHeight: 320, overflow: "auto" }}>
        <table className="num" aria-rowcount={rows.length + 1} style={{ borderCollapse: "collapse", width: "100%" }}>
          <caption>{titleWithValidity(p.caption, p.validity)}</caption>
          <thead>
            {table.getHeaderGroups().map((group) => (
              <tr key={group.id} aria-rowindex={1}>
                {group.headers.map((header) => (
                  <th key={header.id} scope="col" style={{ ...cellStyle, position: "sticky", top: 0, background: "var(--raised)" }}>
                    {String(header.column.columnDef.header)}
                  </th>
                ))}
              </tr>
            ))}
          </thead>
          <tbody>
            {before > 0 && <tr aria-hidden="true"><td style={{ height: before, padding: 0 }} /></tr>}
            {items.map((item) => (
              <tr key={item.key} aria-rowindex={item.index + 2}>
                {rows[item.index]?.getAllCells().map((cell) => {
                  const value = cell.getValue() as number | null;
                  return (
                    <td key={cell.id} style={cellStyle} title={value === null ? "not available" : String(value)}>
                      {value === null ? "—" : formatNumber(value, { format })}
                    </td>
                  );
                })}
              </tr>
            ))}
            {after > 0 && <tr aria-hidden="true"><td style={{ height: after, padding: 0 }} /></tr>}
          </tbody>
        </table>
      </div>
      <Button variant="secondary" onPress={() => p.onDownloadCsv(toCsv(p.table))}>Download CSV</Button>
    </div>
  );
}
