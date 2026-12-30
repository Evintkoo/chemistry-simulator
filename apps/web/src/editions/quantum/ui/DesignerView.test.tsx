import { afterEach, expect, it } from "vitest";
import { page } from "vitest/browser";
import { cleanup, render } from "../../../../../../packages/ui/src/testdata/render.tsx";
import { designerProps } from "../testdata/basis.ts";
import { DesignerView } from "./DesignerView.tsx";

afterEach(cleanup);

it("keeps its heading while loading and without a structure", async () => {
  render(<DesignerView {...designerProps} data={{ state: "loading" }} />);
  await expect.element(page.getByRole("heading", { level: 1, name: "Method and basis" })).toBeVisible();
  cleanup();
  render(<DesignerView {...designerProps} data={{ state: "ready", value: { structure: null, draft: null, recipeBase: null } }} />);
  await expect.element(page.getByText("No molecule yet")).toBeVisible();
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
