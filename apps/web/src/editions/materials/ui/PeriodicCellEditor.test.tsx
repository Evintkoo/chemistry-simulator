import { useState } from "react";
import { afterEach, expect, it } from "vitest";
import { page, userEvent } from "vitest/browser";
import type { MaterialsStructure } from "@bstudio/contracts";
import { cleanup, renderThemed } from "../../../../../../packages/ui/src/testdata/render.tsx";
import { PeriodicCellEditor } from "./PeriodicCellEditor.tsx";
import { lattice } from "./testdata/lattice.ts";

afterEach(cleanup);

const none = () => {};
function Probe({ seen, invalid }: { readonly seen: MaterialsStructure[]; readonly invalid: number[] }) {
  const [structure, setStructure] = useState(() => lattice());
  return (
    <PeriodicCellEditor structure={structure} saveState="saved" canUndo={false} canRedo={false} deleteBlocked={null}
      onChange={(next) => { seen.push(next); setStructure(next); }} onInvalid={(n) => invalid.push(n)} onDelete={none}
      onUndo={none} onRedo={none} onSave={none} onReload={none} />
  );
}

it("applies a number, keeps a text that is no number and counts it", async () => {
  const seen: MaterialsStructure[] = [];
  const invalid: number[] = [];
  renderThemed(<Probe seen={seen} invalid={invalid} />);
  const field = page.getByLabelText("Cell x (σ)");
  await field.fill("7");
  expect(seen.at(-1)!.cell[0]).toBe(7);
  await field.fill("-");
  await expect.element(field).toHaveValue("-");
  expect(invalid).toEqual([0, 1]);
  expect(seen).toHaveLength(1);
});

it("deletes only a single selected atom", async () => {
  renderThemed(<Probe seen={[]} invalid={[]} />);
  await expect.element(page.getByRole("button", { name: "Delete atom" })).toHaveAttribute("aria-disabled", "true");
  await expect.element(page.getByText("Select one atom first")).toBeVisible();
});

it("says so when there is no structure", async () => {
  renderThemed(<PeriodicCellEditor structure={null} saveState="saved" canUndo={false} canRedo={false} deleteBlocked={null}
    onChange={none} onInvalid={none} onDelete={none} onUndo={none} onRedo={none} onSave={none} onReload={none} />);
  await expect.element(page.getByText("No structure yet. Generate a lattice or import a file.")).toBeVisible();
});

it("stops counting a bad field when an undo puts a number back", async () => {
  const invalid: number[] = [];
  const editor = (structure: MaterialsStructure) => (
    <PeriodicCellEditor structure={structure} saveState="saved" canUndo deleteBlocked={null} canRedo={false}
      onChange={none} onInvalid={(n) => invalid.push(n)} onDelete={none} onUndo={none} onRedo={none} onSave={none} onReload={none} />
  );
  const view = renderThemed(editor(lattice()));
  await userEvent.fill(page.getByRole("textbox", { name: "Cell x (σ)" }), "abc");
  await expect.poll(() => invalid.at(-1)).toBe(1);
  view.rerender(editor(lattice()));
  await expect.poll(() => invalid.at(-1)).toBe(0);
});

it("waits while loading", async () => {
  renderThemed(<PeriodicCellEditor loading structure={null} saveState="saved" canUndo={false} canRedo={false} deleteBlocked={null}
    onChange={none} onInvalid={none} onDelete={none} onUndo={none} onRedo={none} onSave={none} onReload={none} />);
  await expect.element(page.getByText("Loading")).toBeVisible();
});

it("keeps the one species, whatever is typed for it", async () => {
  const seen: MaterialsStructure[] = [];
  const view = renderThemed(<Probe seen={seen} invalid={[]} />);
  await userEvent.fill(page.elementLocator(view.container.querySelector<HTMLInputElement>("#geometry-1-species")!), "B");
  expect(seen).toEqual([]);
});
