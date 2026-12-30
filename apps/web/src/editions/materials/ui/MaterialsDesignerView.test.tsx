import { afterEach, expect, it } from "vitest";
import { page } from "vitest/browser";
import { cleanup, renderThemed } from "../../../../../../packages/ui/src/testdata/render.tsx";
import { limits } from "../content.ts";
import { MaterialsDesignerView } from "./MaterialsDesignerView.tsx";

afterEach(cleanup);

it("shows the model limits and offers an older draft", async () => {
  let applied = 0;
  renderThemed(<MaterialsDesignerView structure={null} form={null} panels={null} notice={null} staleDraft onApplyDraft={() => { applied += 1; }}
    inspector={{ title: "Model", limits, sections: [] }} />);
  for (const limit of limits) await expect.element(page.getByText(limit)).toBeVisible();
  await page.getByRole("button", { name: "Apply the older settings" }).click();
  expect(applied).toBe(1);
});

it("folds the studies under the one run", async () => {
  renderThemed(<MaterialsDesignerView structure={null} form={null} notice={null} staleDraft={false} onApplyDraft={() => {}}
    panels={<p>Sweep form</p>} inspector={{ title: "Structure and model", limits: [], sections: [] }} />);
  await expect.element(page.getByText("Sweep form")).not.toBeVisible();
  await page.getByText("Studies: run many at once, or remove an atom").click();
  await expect.element(page.getByText("Sweep form")).toBeVisible();
});
