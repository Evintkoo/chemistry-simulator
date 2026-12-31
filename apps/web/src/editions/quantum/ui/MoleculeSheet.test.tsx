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
