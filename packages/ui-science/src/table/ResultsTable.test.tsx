import { NumberFormatProvider } from "@bstudio/ui";
import { afterEach, expect, it } from "vitest";
import { userEvent } from "vitest/browser";
import { cleanup, renderThemed } from "../../../ui/src/testdata/render.tsx";
import { ResultsTable } from "./ResultsTable.tsx";

afterEach(cleanup);

const table = {
  x: { id: "s", label: "step", unit: "1", values: [0, 1, 2, 3] },
  y: [{ id: "e", label: "E", unit: "epsilon", values: [-1, null, Number.NaN, 0.1 + 0.2] }],
};
const base = { caption: "Energy", table, validity: "accepted" as const, onDownloadCsv: () => {} };
const values = (c: HTMLElement) => [...c.querySelectorAll("tbody tr td:nth-child(2)")].map((td) => td.textContent);

it("shows gaps, NaN and rounded values, with the full value in the title", () => {
  const { container } = renderThemed(<ResultsTable {...base} />);
  expect(values(container).slice(1)).toEqual(["—", "NaN", "0.3"]);
  expect(container.querySelector("tbody tr:nth-child(4) td:nth-child(2)")?.getAttribute("title")).toBe("0.30000000000000004");
  expect(container.querySelector("caption")?.textContent).toBe("Energy");
});

it("follows the number format preference", () => {
  const { container } = renderThemed(
    <NumberFormatProvider value="scientific"><ResultsTable {...base} /></NumberFormatProvider>,
  );
  expect(values(container).at(-1)).toBe("3.00000e-1");
});

it("labels a result that is not accepted", () => {
  const { container } = renderThemed(<ResultsTable {...base} validity="nonconverged" />);
  expect(container.querySelector("caption")?.textContent).toBe("Energy (Not converged)");
});

it("downloads the CSV", async () => {
  const csv: string[] = [];
  const { container } = renderThemed(<ResultsTable {...base} onDownloadCsv={(c) => csv.push(c)} />);
  await userEvent.click(container.querySelector("button")!);
  expect(csv).toEqual(["step (1),E (epsilon)\r\n0,-1\r\n1,\r\n2,NaN\r\n3,0.30000000000000004\r\n"]);
});

it("renders only the visible part of 100,000 rows", () => {
  const long = Float64Array.from({ length: 100_000 }, (_, i) => i);
  const { container } = renderThemed(
    <ResultsTable {...base} table={{ x: { id: "s", label: "step", unit: "1", values: long }, y: [] }} />,
  );
  expect(container.querySelector("table")?.getAttribute("aria-rowcount")).toBe("100001");
  expect(container.querySelectorAll("tbody tr").length).toBeLessThan(100);
});

it("keeps only the rows on screen, and keeps an empty table", async () => {
  const long = { x: { ...table.x, values: Array.from({ length: 500 }, (_, i) => i) }, y: [] };
  const view = renderThemed(<ResultsTable {...base} table={long} />);
  view.container.querySelector('[role="group"]')!.scrollTop = 8000;
  await expect.poll(() => view.container.querySelector('tr[aria-rowindex="2"]')).toBeNull();
  expect(view.container.querySelectorAll("tbody tr").length).toBeLessThan(60);
  view.rerender(<ResultsTable {...base} table={{ x: { ...table.x, values: [] }, y: [] }} />);
  await expect.poll(() => view.container.querySelectorAll("tbody tr").length).toBe(0);
});
