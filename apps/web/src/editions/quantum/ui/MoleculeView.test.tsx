import { afterEach, expect, it } from "vitest";
import { page } from "vitest/browser";
import { networkError } from "@bstudio/web-client";
import { cleanup, render } from "../../../../../../packages/ui/src/testdata/render.tsx";
import { viewProps } from "../testdata/moleculeView.ts";
import { MoleculeView } from "./MoleculeView.tsx";

afterEach(cleanup);

const heading = () => page.getByRole("heading", { level: 1, name: "Molecule" });

it("keeps its heading while loading and on error", async () => {
  render(<MoleculeView {...viewProps} data={{ state: "loading" }} />);
  await expect.element(heading()).toBeVisible();
  cleanup();
  render(<MoleculeView {...viewProps} data={{ state: "error", error: networkError() }} />);
  await expect.element(heading()).toBeVisible();
  await expect.element(page.getByText("network")).toBeVisible();
});

it("opens the draft, edits it and can undo", async () => {
  const sent: unknown[] = [];
  render(<MoleculeView {...viewProps} draft={{ ...viewProps.draft, edit: (_, value) => sent.push(value) }} />);
  await page.getByRole("button", { name: "Add nucleus" }).click();
  await page.getByRole("button", { name: "Undo" }).click();
  const atoms = (sent as { value: { atoms: { id: number }[] } }[]).map((s) => s.value.atoms.map((a) => a.id));
  expect(atoms).toEqual([[1, 2, 3], [1, 2]]);
});
