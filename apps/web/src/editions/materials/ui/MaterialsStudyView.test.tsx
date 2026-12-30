import { afterEach, expect, it } from "vitest";
import { page } from "vitest/browser";
import { cleanup, renderThemed } from "../../../../../../packages/ui/src/testdata/render.tsx";
import { limits } from "../content.ts";
import { MaterialsStudyView } from "./MaterialsStudyView.tsx";

afterEach(cleanup);

it("shows the points, the children and the model limits", async () => {
  renderThemed(<MaterialsStudyView notice={null} panel={{ title: "Sweep", excluded: 1, filter: "all", canRetry: false,
    onFilter: () => {}, onRetry: () => {}, points: [] }}><p>Matrix</p></MaterialsStudyView>);
  await expect.element(page.getByText("Excluded points: 1")).toBeVisible();
  await expect.element(page.getByText("Matrix")).toBeVisible();
  for (const limit of limits) await expect.element(page.getByText(limit)).toBeVisible();
});
