import { afterEach, expect, it } from "vitest";
import { page } from "vitest/browser";
import { cleanup, render } from "../../../../../../packages/ui/src/testdata/render.tsx";
import { structureRevision } from "../../../../../../tests/web/fixtures.ts";
import { moleculeOf } from "../model/molecules.ts";
import { h2Structure } from "../model/starter.ts";
import { designerProps } from "../testdata/basis.ts";
import { DesignerView } from "./DesignerView.tsx";

afterEach(cleanup);

it("keeps its heading while loading and without a structure", async () => {
  render(<DesignerView {...designerProps} data={{ state: "loading" }} />);
  await expect.element(page.getByRole("heading", { level: 1, name: "New calculation" })).toBeVisible();
  cleanup();
  render(<DesignerView {...designerProps} data={{ state: "ready", value: { structure: null, draft: null, recipeBase: null, name: "Water" } }} />);
  await expect.element(page.getByText("No molecule yet")).toBeVisible();
});

it("names the molecule in its heading and keeps the method and catalog entry under Details", async () => {
  render(<DesignerView {...designerProps} />);
  const name = designerProps.data.state === "ready" ? designerProps.data.value.name : "";
  await expect.element(page.getByRole("heading", { level: 1, name: `New calculation: ${name}` })).toBeVisible();
  await expect.element(page.getByText("Method: RHF")).not.toBeVisible();
  await page.getByText("Details", { exact: true }).click();
  await expect.element(page.getByText("Method: RHF")).toBeVisible();
});

it("submits the request by basis name", async () => {
  const sent: unknown[] = [];
  render(<DesignerView {...designerProps} intents={{ ...designerProps.intents, submit: async (input) => { sent.push(input); } }} />);
  await page.getByRole("button", { name: "Run live" }).click();
  expect(sent).toMatchObject([{ structureId: "s", parameters: { basis: { name: "sto-3g" }, method: "rhf" } }]);
});

it("is blocked with the reason when the server is away", async () => {
  render(<DesignerView {...designerProps} connectivity={{ status: "offline", lastConfirmedAt: null }} />);
  await expect.element(page.getByText("Server not reachable")).toBeVisible();
});

const ready = (draft: object | null = null) => ({ ...(designerProps.data as { state: "ready"; value: object }), value: { ...(designerProps.data as { value: object }).value, draft } }) as never;

it("saves each change as the draft, validates and drops the last answer", async () => {
  const edits: unknown[] = [];
  const asked: unknown[] = [];
  const answers: unknown[] = [];
  render(<DesignerView {...designerProps} data={ready({ structureId: "s", basis: "6-31g" })}
    sync={{ ...designerProps.sync, edit: (kind, value) => edits.push([kind, value]) }} setValidation={(v) => answers.push(v)}
    intents={{ ...designerProps.intents, validate: async (input) => { asked.push(input); } }} />);
  await page.getByRole("button", { name: "Validate" }).click();
  expect(asked).toMatchObject([{ parameters: { basis: { name: "6-31g" } } }]);
  await page.getByLabelText("Basis", { exact: true }).selectOptions("sto-3g");
  expect(edits).toMatchObject([["recipe", { value: { basis: "sto-3g", structureId: "s" } }]]);
  expect(answers).toEqual([null]);
});

it("sends nothing for settings that read as no recipe, and shows what the server said", async () => {
  const asked: unknown[] = [];
  const view = render(<DesignerView {...designerProps} data={ready({ basis: "none", maxIterations: "x" })}
    intents={{ validate: async (i) => { asked.push(i); }, submit: async (i) => { asked.push(i); } }} />);
  await page.getByRole("button", { name: "Validate" }).click();
  await page.getByRole("button", { name: "Run live" }).click({ force: true });
  expect(asked).toEqual([]);
  view.rerender(<DesignerView {...designerProps} validation={{ ok: true, issues: [] } as never} />);
  await expect.element(page.getByText("The server accepts this recipe.")).toBeVisible();
  view.rerender(<DesignerView {...designerProps} validation={{ ok: false, issues: [{ message: "No." }, { message: "Never." }] } as never} />);
  await expect.element(page.getByText("The server refuses this recipe: No.; Never.")).toBeVisible();
});

it("takes the server's draft when the two differ", async () => {
  const used: string[] = [];
  const conflict = (recipe: object | null) => ({ ...designerProps.sync, useServer: () => used.push("server"),
    state: { ...designerProps.sync.state, status: "conflict" as const, server: recipe === null ? null : { projectId: "p", rowVersion: 1, updatedAt: null, structure: null, recipe } } });
  const view = render(<DesignerView {...designerProps} sync={conflict({ value: { basis: "6-31g" } }) as never} />);
  await page.getByRole("button", { name: /server|theirs|other/i }).click();
  await expect.element(page.getByLabelText("Basis", { exact: true })).toHaveValue("6-31g");
  view.rerender(<DesignerView {...designerProps} sync={conflict(null) as never} />);
  await page.getByRole("button", { name: /server|theirs|other/i }).click();
  await expect.element(page.getByLabelText("Basis", { exact: true })).toHaveValue("sto-3g");
  expect(used).toEqual(["server", "server"]);
});

it("shows what cannot be read, offers to try again and knows no basis without a quantum worker", async () => {
  let reloads = 0;
  const action = { ...designerProps.action, reload: () => { reloads += 1; } };
  const error = { code: "unavailable" as const, status: 503, traceId: "tr", message: "m", recoverable: true, issues: [] };
  const view = render(<DesignerView {...designerProps} action={action} data={{ state: "error", error }} />);
  await page.getByRole("button", { name: /again|retry/i }).click();
  view.rerender(<DesignerView {...designerProps} action={action} capabilities={undefined} capabilitiesError={error} />);
  await expect.element(page.getByRole("alert")).toBeVisible();
  view.rerender(<DesignerView {...designerProps} capabilities={{ ...designerProps.capabilities!, editions: [] }} />);
  await expect.element(page.getByRole("button", { name: "Run live" })).toHaveAttribute("aria-disabled", "true");
  expect(reloads).toBe(1);
});

it("counts the p shells of a heavier atom, and gives no occupied count for an impossible spin", async () => {
  const of = (structure: object) => ({ state: "ready" as const, value: { structure: { ...structureRevision, id: "s", structure }, draft: null, recipeBase: null, name: "W" } });
  const view = render(<DesignerView {...designerProps} data={of(moleculeOf("water")) as never} />);
  await page.getByText("Details", { exact: true }).click();
  await expect.poll(() => view.container.textContent).toContain("s s p");
  view.rerender(<DesignerView {...designerProps} data={of({ ...h2Structure, multiplicity: 2 }) as never} />);
  await expect.poll(() => view.container.textContent).toMatch(/Occupied orbitals\s*—/);
});
