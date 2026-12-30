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
