import { afterEach, expect, it } from "vitest";
import { page, userEvent } from "vitest/browser";
import { cleanup, renderThemed } from "../../../../../../packages/ui/src/testdata/render.tsx";
import { moleculeOf } from "../model/molecules.ts";
import { MoleculeSheet } from "./MoleculeSheet.tsx";

afterEach(cleanup);

it.each(["{Backspace}", "1.5a"])("does not use a molecule while a coordinate reads %s", async (keys) => {
  const used: unknown[] = [];
  renderThemed(<MoleculeSheet open start={moleculeOf("h2")} onEdit={() => {}} onUse={(s) => used.push(s)} onClose={() => {}} />);
  const field = page.getByRole("textbox", { name: "x of atom 1" });
  await field.click();
  (field.element() as HTMLInputElement).select();
  await userEvent.keyboard(keys);
  await expect.element(field).toHaveAttribute("aria-invalid", "true");
  await expect.element(page.getByText("x of atom 1 is not a number")).toBeVisible();
  await expect.element(page.getByRole("button", { name: "Use this molecule" })).toBeDisabled();
  (field.element() as HTMLInputElement).select();
  await userEvent.keyboard("0.5");
  await page.getByRole("button", { name: "Use this molecule" }).click();
  expect(used).toHaveLength(1);
});

it("says why a file could not be read, and reads it again when chosen again", async () => {
  const asked: string[] = [];
  renderThemed(<MoleculeSheet open start={moleculeOf("h2")} onEdit={() => {}} onUse={() => {}} onClose={() => {}}
    onImport={async (file) => { asked.push(file.name); return "line 2 has no element"; }} />);
  const input = document.querySelector<HTMLInputElement>('input[type="file"]')!;
  const file = new File(["1\n\n?? 0 0 0"], "bad.xyz");
  await userEvent.upload(input, file);
  await expect.element(page.getByText("The file could not be read: line 2 has no element")).toBeVisible();
  await userEvent.upload(input, file);
  await expect.poll(() => asked.length).toBe(2);
});
