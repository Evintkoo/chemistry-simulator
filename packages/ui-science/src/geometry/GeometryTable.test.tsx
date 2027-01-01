import type { RowEdit } from "@bstudio/contracts";
import { afterEach, expect, it } from "vitest";
import { userEvent } from "vitest/browser";
import { cleanup, renderThemed } from "../../../ui/src/testdata/render.tsx";
import { GeometryTable } from "./GeometryTable.tsx";

afterEach(cleanup);

const base = {
  rows: [
    { id: 1, species: "Ar", raw: ["0", "0", "0"] as [string, string, string] },
    { id: 2, species: "Ar", raw: ["1", "2", "3"] as [string, string, string] },
  ],
  unit: "sigma",
  readOnly: false,
  errors: {},
  selectedIds: [],
  onSelect: () => {},
  onEdit: () => {},
};

it("reports an edit with the raw text", async () => {
  const edits: RowEdit[] = [];
  const { container } = renderThemed(<GeometryTable {...base} onEdit={(e) => edits.push(e)} />);
  await userEvent.fill(container.querySelector<HTMLInputElement>("#geometry-2-y")!, "1.50e0");
  expect(edits).toEqual([{ id: 2, field: "y", raw: "1.50e0" }]);
});

it("has no editable cell when read only", () => {
  const { container } = renderThemed(<GeometryTable {...base} readOnly />);
  expect(container.querySelectorAll("input")).toHaveLength(0);
});

it("shows an error in its cell and marks the selection", async () => {
  const picked: (readonly number[])[] = [];
  const { container } = renderThemed(
    <GeometryTable {...base} errors={{ "2.y": "bad" }} selectedIds={[1]} onSelect={(ids) => picked.push(ids)} />,
  );
  expect(container.querySelector('tr[data-id="2"] td:nth-child(4)')?.textContent).toContain("bad");
  expect(container.querySelector('tr[data-id="1"]')?.getAttribute("aria-selected")).toBe("true");
  await userEvent.click(container.querySelector('tr[data-id="2"] th')!);
  expect(picked).toEqual([[2]]);
});

it("selects a row with Enter, not from a field in it, and keeps only the rows on screen", async () => {
  const picked: (readonly number[])[] = [];
  const rows = Array.from({ length: 200 }, (_, i) => ({ id: i + 1, species: "Ar", raw: ["0", "0", "0"] as [string, string, string] }));
  const { container } = renderThemed(<GeometryTable {...base} rows={rows} onSelect={(ids) => picked.push(ids)} />);
  container.querySelector<HTMLInputElement>("#geometry-1-x")!.focus();
  await userEvent.keyboard("{Enter}");
  container.querySelector<HTMLElement>('tr[data-id="2"]')!.focus();
  await userEvent.keyboard("{Enter}");
  await userEvent.keyboard("a");
  expect(picked).toEqual([[2]]);
  expect(container.querySelectorAll("tr[data-id]").length).toBeLessThan(200);
  container.querySelector(".ui-geometry")!.scrollTop = 4000;
  await expect.poll(() => container.querySelector('tr[data-id="1"]')).toBeNull();
});
