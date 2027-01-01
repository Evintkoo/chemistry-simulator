import type { GeometryTableProps, RowEdit } from "@bstudio/contracts";
import { Input, NumericInput } from "@bstudio/ui";
import { useVirtualizer } from "@tanstack/react-virtual";
import { useRef } from "react";

const ROW_HEIGHT = 40;
const cell = { height: ROW_HEIGHT, padding: "0 4px", borderBottom: "1px solid var(--border)", verticalAlign: "top" } as const;
const hidden = { position: "absolute", width: 1, height: 1, overflow: "hidden", clipPath: "inset(50%)", whiteSpace: "nowrap" } as const;
const AXES = ["x", "y", "z"] as const;

export function GeometryTable(p: GeometryTableProps) {
  const scroller = useRef<HTMLDivElement>(null);
  const virtual = useVirtualizer({
    count: p.rows.length,
    getScrollElement: () => scroller.current,
    estimateSize: () => ROW_HEIGHT,
    overscan: 8,
    initialRect: { width: 0, height: 320 },
  });
  const items = virtual.getVirtualItems();
  const before = items[0]?.start ?? 0;
  const after = virtual.getTotalSize() - (items.at(-1)?.end ?? 0);
  const selected = new Set(p.selectedIds);

  const field = (id: number, name: RowEdit["field"], raw: string) => {
    if (p.readOnly) return raw;
    const inputId = `geometry-${id}-${name}`;
    const error = p.errors[`${id}.${name}`];
    const errorId = `${inputId}-error`;
    const common = {
      id: inputId,
      onChange: (next: string) => p.onEdit({ id, field: name, raw: next }),
      invalid: error !== undefined,
      ...(error === undefined ? {} : { describedBy: errorId }),
    };
    return (
      <>
        <label htmlFor={inputId} style={hidden}>{`${name} of atom ${id}`}</label>
        {name === "species" ? <Input {...common} value={raw} /> : <NumericInput {...common} rawValue={raw} />}
        {error !== undefined && <span id={errorId} style={{ color: "var(--danger)" }}>{error}</span>}
      </>
    );
  };

  return (
    <div ref={scroller} tabIndex={0} role="group" aria-label="Geometry" className="ui-geometry"
      // Relative, so that the hidden labels scroll with the table instead of widening the page.
      style={{ position: "relative", maxHeight: 320, overflow: "auto" }}>
      <table className="num" aria-rowcount={p.rows.length + 1} style={{ borderCollapse: "collapse", width: "100%" }}>
        <thead>
          <tr aria-rowindex={1}>
            {["Atom", "Species", ...AXES.map((axis) => `${axis} (${p.unit})`)].map((title) => (
              <th key={title} scope="col" style={{ ...cell, position: "sticky", top: 0, background: "var(--raised)", zIndex: 1 }}>
                {title}
              </th>
            ))}
          </tr>
        </thead>
        <tbody>
          {before > 0 && <tr aria-hidden="true"><td style={{ height: before, padding: 0 }} /></tr>}
          {items.map((item) => {
            // The list is virtualized over these rows.
            const row = p.rows[item.index]!;
            return (
              <tr
                key={row.id}
                data-id={row.id}
                aria-rowindex={item.index + 2}
                aria-selected={selected.has(row.id)}
                tabIndex={0}
                onClick={() => p.onSelect([row.id])}
                onKeyDown={(e) => {
                  if (e.key === "Enter" && e.target === e.currentTarget) p.onSelect([row.id]);
                }}
                style={selected.has(row.id) ? { outline: "2px solid var(--accent)", outlineOffset: -2 } : undefined}
              >
                <th scope="row" style={cell}>{row.id}</th>
                <td style={cell}>{field(row.id, "species", row.species)}</td>
                {AXES.map((axis, i) => <td key={axis} style={cell}>{field(row.id, axis, row.raw[i]!)}</td>)}
              </tr>
            );
          })}
          {after > 0 && <tr aria-hidden="true"><td style={{ height: after, padding: 0 }} /></tr>}
        </tbody>
      </table>
    </div>
  );
}
