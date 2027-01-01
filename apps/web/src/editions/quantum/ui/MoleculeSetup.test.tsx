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

const base = { setup: start, was: {}, problems: [], primary: null, secondary: null, busy: false, blocked: null, preview: null, running: false };

it("changes molecule, detail and every further setting, and asks to edit the molecule", async () => {
  const seen: MolSetup[] = [];
  const pressed: string[] = [];
  renderThemed(<MoleculeSetup {...base} onChange={(s) => seen.push(s)} onUndo={() => {}} onAct={() => {}} onEditMolecule={() => pressed.push("edit")} extra={<p>More</p>} />);
  await page.getByRole("radio", { name: "Water" }).click({ force: true });
  await page.getByRole("radio", { name: "Better (6-31G)" }).click({ force: true });
  await page.getByRole("button", { name: "Build or import…" }).click();
  await page.getByText("More settings").click();
  await page.getByRole("textbox", { name: "Damping" }).fill("0.2");
  await page.getByLabelText("Integral storage").selectOptions("direct");
  await page.getByRole("checkbox", { name: "Speed up settling (DIIS)" }).click();
  expect(seen.map((s) => [s.structure.atoms.length, s.raw.basis, s.raw.damping, s.raw.provider])).toEqual([
    [3, start.raw.basis, start.raw.damping, start.raw.provider], [2, "6-31g", start.raw.damping, start.raw.provider],
    [2, start.raw.basis, "0.2", start.raw.provider], [2, start.raw.basis, start.raw.damping, "direct"], [2, start.raw.basis, start.raw.damping, start.raw.provider],
  ]);
  expect(pressed).toEqual(["edit"]);
});

it("marks what changed, says what is wrong and offers the actions the page allows", async () => {
  const pressed: string[] = [];
  const own = { ...start, structure: { ...moleculeOf("h2"), atoms: [moleculeOf("h2").atoms[0]!] } };
  const props = { ...base, setup: own, onChange: () => {}, onUndo: () => pressed.push("undo"), onAct: (a: string) => pressed.push(a), onEditMolecule: () => {} };
  const view = renderThemed(<MoleculeSetup {...props} was={{ basis: "Quick" }} problems={["Too many electrons"]} primary="stop" secondary="keep"
    preview={{ shown: false, onToggle: () => pressed.push("show") }} blocked="Server not reachable" />);
  await expect.element(page.getByRole("button", { name: "Edit molecule…" })).toBeVisible();
  await expect.element(page.getByText("Detail · was Quick")).toBeVisible();
  await expect.element(page.getByText("Too many electrons")).toBeVisible();
  await expect.element(page.getByText("The stopped run is kept as partial.")).toBeVisible();
  await page.getByRole("button", { name: "Show the new start" }).click();
  await page.getByRole("button", { name: "Undo changes" }).click();
  await page.getByRole("button", { name: "Keep" }).click();
  view.rerender(<MoleculeSetup {...props} was={{ basis: "Quick" }} preview={{ shown: true, onToggle: () => {} }} running primary="again" secondary="after" />);
  await expect.element(page.getByText("The picture shows the new start. The run goes on in the background.")).toBeVisible();
  await page.getByRole("button", { name: "Run again" }).click();
  await page.getByRole("button", { name: "Run after this one" }).click();
  view.rerender(<MoleculeSetup {...props} was={{ basis: "Quick" }} preview={{ shown: true, onToggle: () => {} }} secondary="update" busy />);
  await expect.element(page.getByText("The picture shows the new start.", { exact: true })).toBeVisible();
  await expect.element(page.getByRole("button", { name: "Show the run" })).toBeVisible();
  await expect.element(page.getByRole("button", { name: "Update queued run" })).toHaveAttribute("aria-disabled", "true");
  view.rerender(<MoleculeSetup {...props} was={{ basis: "Quick" }} />);
  await expect.element(page.getByText(/Changes apply to a new run\./)).toBeVisible();
  expect(pressed).toEqual(["show", "undo", "keep", "again", "after"]);
});
