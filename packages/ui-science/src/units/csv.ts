import type { Column, SeriesTable } from "@bstudio/contracts";

export function columnHeader(c: Column): string {
  return c.unit === "" ? c.label : `${c.label} (${c.unit})`;
}

// A leading =, +, - or @ would run as a formula in a spreadsheet.
function textCell(text: string): string {
  const safe = /^[=+\-@]/.test(text) ? `'${text}` : text;
  return /[",\r\n]/.test(safe) ? `"${safe.replaceAll('"', '""')}"` : safe;
}

/** RFC 4180. Numbers are written in full; a missing value is an empty field. */
export function toCsv(t: SeriesTable): string {
  const columns = [t.x, ...t.y];
  const lines = [columns.map((c) => textCell(columnHeader(c))).join(",")];
  for (let row = 0; row < t.x.values.length; row += 1) {
    lines.push(columns.map((c) => {
      const value = c.values[row];
      return value === null || value === undefined ? "" : String(value);
    }).join(","));
  }
  return lines.map((line) => `${line}\r\n`).join("");
}
