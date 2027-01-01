import { afterEach, expect, it } from "vitest";
import { page, userEvent } from "vitest/browser";
import type { QuantumStructure } from "@bstudio/contracts";
import { importPreview, structureRevision } from "../../../../../../tests/web/fixtures.ts";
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

const click = (name: string | RegExp) => page.getByRole("button", { name, exact: typeof name === "string" }).click();
const box = (name: string) => page.getByRole("textbox", { name, exact: true });
const preview = {
  preview: { ...importPreview, atomCount: 2, warnings: [{ path: "/atoms", code: "comment_ignored", message: "a comment was ignored" }] },
  options: { format: "xyz" as const, units: "bohr" as const, charge: 0, multiplicity: 1 },
};

it("imports only once units, charge and multiplicity are given, and uses or drops the preview", async () => {
  const calls: unknown[] = [];
  const intents = { commit: async () => {}, preview: async (file: File, choice: unknown) => void calls.push([file.name, choice]),
    useImport: async (pending: unknown) => void calls.push(["use", pending === preview]) };
  const element = (pending: typeof preview | null, status?: "conflict") => (
    <MoleculeView {...viewProps} intents={intents} pending={pending as never} setPending={(p) => calls.push(["set", p])}
      draft={status ? { ...viewProps.draft, state: { ...viewProps.draft.state, status } } : viewProps.draft} />
  );
  const view = render(element(null));
  const input = () => view.container.querySelector<HTMLInputElement>('[aria-label="Import"] input[type="file"]')!;
  expect(input().disabled).toBe(true);
  await userEvent.selectOptions(page.getByRole("combobox", { name: "Units in the file" }), "bohr");
  await userEvent.fill(box("Charge of the file"), "0");
  await userEvent.fill(box("Multiplicity of the file"), "1");
  await userEvent.upload(input(), new File(["x"], "h2.xyz"));
  input().removeAttribute("accept");
  await userEvent.upload(input(), new File(["x"], "h2.txt"));
  await expect.element(page.getByText(/^File refused:/)).toBeVisible();
  view.rerender(element(preview));
  await expect.element(page.getByRole("list", { name: "Warnings" })).toBeVisible();
  await click("Use this structure");
  await click("Cancel");
  expect(calls).toEqual([["h2.xyz", { units: "bohr", charge: 0, multiplicity: 1 }], ["use", true], ["set", null]]);
  view.rerender(element(preview, "conflict"));
  await expect.element(page.getByRole("button", { name: "Use this structure" })).toHaveAttribute("aria-disabled", "true");
});

it("edits coordinates, charge and selection, and commits what is shown", async () => {
  const committed: { atoms: { id: number; xyz_bohr: number[] }[]; charge: number }[] = [];
  const view = render(<MoleculeView {...viewProps} intents={{ ...viewProps.intents, commit: async (s) => void committed.push(s as never) }} />);
  const cell = (id: number, axis: string) => view.container.querySelector<HTMLInputElement>(`input[id$="${id}-${axis}"]`)!;
  await userEvent.fill(page.elementLocator(cell(1, "x")), "abc");
  await expect.element(page.getByRole("button", { name: "Commit revision" })).toHaveAttribute("aria-disabled", "true");
  await userEvent.fill(page.elementLocator(cell(1, "x")), "0.5");
  await userEvent.selectOptions(page.getByRole("combobox", { name: "Display unit" }), "angstrom");
  await userEvent.selectOptions(page.getByRole("combobox", { name: "Display unit" }), "bohr");
  await userEvent.selectOptions(page.getByRole("combobox", { name: "Element", exact: true }), "8");
  await click("Add nucleus");
  await userEvent.fill(box("Charge"), "x");
  await userEvent.fill(box("Charge"), "1");
  await userEvent.fill(box("Spin multiplicity"), "1");
  const stage = view.container.querySelector<HTMLElement>(".bsim-stage")!;
  stage.focus();
  for (let i = 0; i < 2; i += 1) await userEvent.keyboard("]");
  await expect.poll(() => view.container.textContent).toContain("Distance");
  await userEvent.keyboard("]");
  await expect.poll(() => view.container.textContent).toContain("Angle");
  await userEvent.keyboard("{Escape}");
  await userEvent.keyboard("]");
  await click("Delete selected");
  await click("Undo");
  await click("Redo");
  await click("Commit revision");
  expect(committed).toHaveLength(1);
  expect(committed[0]!.charge).toBe(1);
  expect(committed[0]!.atoms).toHaveLength(2);
}, 60_000);

it("offers an older draft, and settles a conflict either way", async () => {
  const calls: string[] = [];
  const shown = (viewProps.draft.state.structure as { value: QuantumStructure }).value;
  const latest = { ...structureRevision, id: "newer", structure: shown };
  const older = { ...shown, charge: 2 };
  const draft = (server: unknown) => ({
    ...viewProps.draft, useServer: () => calls.push("server"), keepMine: () => calls.push("mine"), flush: () => calls.push("save"),
    state: { ...viewProps.draft.state, status: "conflict" as const, structure: { baseRevisionId: "gone", value: older },
      server: { ...viewProps.draft.state.server!, structure: server as never } },
  });
  const view = render(<MoleculeView {...viewProps} data={{ state: "ready", value: { latest: latest as never, revisions: [latest as never] } }}
    draft={draft({ baseRevisionId: "newer", value: { ...older, charge: -2 } })} />);
  await click("Open older draft");
  await expect.element(box("Charge")).toHaveValue("2");
  await click("Keep mine");
  await click("Use server draft");
  await expect.element(box("Charge")).toHaveValue("-2");
  expect(calls).toEqual(["mine", "server"]);
  view.unmount();
  render(<MoleculeView {...viewProps} draft={draft(null)} />);
  await click("Use server draft");
  await expect.element(box("Charge")).toHaveValue("0");
});

it("drops a nucleus picked a second time, and never reuses an id of an older revision", async () => {
  const shown = (viewProps.draft.state.structure as { value: QuantumStructure }).value;
  const old = { ...shown, atoms: [...shown.atoms, { id: 7, z: 1, xyz_bohr: [0, 0, 3] as [number, number, number] }] };
  const edits: { value: QuantumStructure }[] = [];
  const view = render(<MoleculeView {...viewProps} data={{ state: "ready", value: { latest: null, revisions: [{ ...structureRevision, structure: old } as never] } }}
    draft={{ ...viewProps.draft, edit: (_, value) => edits.push(value as never) }} />);
  const stage = view.container.querySelector<HTMLElement>(".bsim-stage")!;
  stage.focus();
  // One at a time builds up a pair; the first picked again is dropped from it.
  for (const key of ["]", "]", "[["]) await userEvent.keyboard(key);
  await click("Delete selected");
  expect(edits.at(-1)!.value.atoms.map((a) => a.id)).toEqual([1]);
  await click("Add nucleus");
  expect(edits.at(-1)!.value.atoms.map((a) => a.id)).toEqual([1, 8]);
});
