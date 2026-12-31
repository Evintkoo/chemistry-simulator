import { useState } from "react";
import { afterEach, expect, it } from "vitest";
import { page, userEvent } from "vitest/browser";
import { cleanup, renderThemed } from "../../../../../../packages/ui/src/testdata/render.tsx";
import { molSetupFromConfig, type MolSetup } from "../model/molSetup.ts";
import { bondAngstrom, moleculeOf } from "../model/molecules.ts";
import { MoleculeSetup } from "./MoleculeSetup.tsx";

afterEach(cleanup);

const start = molSetupFromConfig({ structure: moleculeOf("h2"), basis: { name: "sto-3g" } });
let now: MolSetup = start;

function Panel() {
  const [setup, setSetup] = useState(start);
  now = setup;
  return <MoleculeSetup setup={setup} was={{}} problems={[]} primary="again" secondary={null} busy={false} blocked={null} preview={null}
    running={false} onChange={setSetup} onUndo={() => setSetup(start)} onAct={() => {}} onEditMolecule={() => {}} />;
}

/** Selects what the field holds and types over it, key by key. */
async function retype(name: string, keys: string) {
  const field = page.getByRole("textbox", { name, exact: true });
  await field.click();
  (field.element() as HTMLInputElement).select();
  await userEvent.keyboard(keys);
  return field;
}

it.each([["1.2", 1.2], ["0.9", 0.9], [".8", 0.8]])("takes a bond length typed as %s", async (text, angstrom) => {
  renderThemed(<Panel />);
  const field = await retype("Bond length (Å)", text);
  await expect.element(field).toHaveValue(text);
  expect(bondAngstrom(now.structure)).toBeCloseTo(angstrom, 9);
});

it("keeps a bond length that is not one, says why and does not run", async () => {
  renderThemed(<Panel />);
  const field = await retype("Bond length (Å)", "0.");
  await expect.element(field).toHaveValue("0.");
  await expect.element(page.getByText("Give a length above 0.1 Å")).toBeVisible();
  await expect.element(page.getByRole("button", { name: "Run again" })).toBeDisabled();
});

it("takes a negative charge typed left to right", async () => {
  renderThemed(<Panel />);
  await userEvent.click(page.getByText("More settings"));
  const field = await retype("Charge", "-1");
  await expect.element(field).toHaveValue("-1");
  expect(now.structure.charge).toBe(-1);
});

it("lets the multiplicity be erased and typed anew", async () => {
  renderThemed(<Panel />);
  await userEvent.click(page.getByText("More settings"));
  const field = await retype("Spin multiplicity", "{Backspace}");
  await expect.element(field).toHaveValue("");
  await expect.element(page.getByRole("button", { name: "Run again" })).toBeDisabled();
  await userEvent.keyboard("3");
  await expect.element(field).toHaveValue("3");
  expect(now.structure.multiplicity).toBe(3);
});
