import { afterEach, expect, it } from "vitest";
import { page } from "vitest/browser";
import { cleanup, render } from "../../../../../../packages/ui/src/testdata/render.tsx";
import { editorProps } from "../testdata/molecule.ts";
import { MoleculeEditor } from "./MoleculeEditor.tsx";

afterEach(cleanup);

it("shows the distance of two selected nuclei in both units", async () => {
  render(<MoleculeEditor {...editorProps} selectedIds={[1, 2]} />);
  const bohr = 0.37 / 0.529177210903 * 2;
  await expect.element(page.getByText(`${bohr} bohr`)).toBeVisible();
  await expect.element(page.getByText(`${bohr * 0.529177210903} angstrom`)).toBeVisible();
});

it("offers both ways out of a conflict", async () => {
  const chosen: string[] = [];
  render(<MoleculeEditor {...editorProps} saveState="conflict" onUseServer={() => chosen.push("server")} onKeepMine={() => chosen.push("mine")} />);
  await page.getByRole("button", { name: "Use server draft" }).click();
  await page.getByRole("button", { name: "Keep mine" }).click();
  expect(chosen).toEqual(["server", "mine"]);
});

it("blocks the commit while a problem is listed", async () => {
  let commits = 0;
  render(<MoleculeEditor {...editorProps} issues={[{ path: "/charge", code: "invalid_value", message: "odd count" }]} onCommit={() => { commits += 1; }} />);
  await page.getByRole("button", { name: "Commit revision" }).click({ force: true });
  expect(commits).toBe(0);
});

it("blocks the commit while the draft is in conflict", async () => {
  let commits = 0;
  render(<MoleculeEditor {...editorProps} saveState="conflict" onCommit={() => { commits += 1; }} />);
  await page.getByRole("button", { name: "Commit revision" }).click({ force: true });
  expect(commits).toBe(0);
  await expect.element(page.getByText("Resolve the draft conflict first")).toBeVisible();
});
