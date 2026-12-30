import { afterEach, expect, it } from "vitest";
import { page } from "vitest/browser";
import { cleanup, renderThemed } from "../../../../../../packages/ui/src/testdata/render.tsx";
import { limits } from "../content.ts";
import { MaterialsStudyView } from "./MaterialsStudyView.tsx";

afterEach(cleanup);

it("puts the answer first and opens the run list only when a point is left out", async () => {
  const panel = { title: "Sweep", excluded: 0, filter: "all" as const, canRetry: false, onFilter: () => {}, onRetry: () => {}, points: [] };
  const view = renderThemed(<MaterialsStudyView notice={null} panel={panel}><p>Matrix</p></MaterialsStudyView>);
  await expect.element(page.getByText("Matrix")).toBeVisible();
  expect(view.container.querySelector("details")!.open).toBe(false);
  expect(view.container.textContent!.indexOf("Matrix")).toBeLessThan(view.container.textContent!.indexOf("Excluded points"));
});

it("shows the points, the children and the model limits", async () => {
  renderThemed(<MaterialsStudyView notice={null} panel={{ title: "Sweep", excluded: 1, filter: "all", canRetry: false,
    onFilter: () => {}, onRetry: () => {}, points: [] }}><p>Matrix</p></MaterialsStudyView>);
  await expect.element(page.getByText("Excluded points: 1")).toBeVisible();
  await expect.element(page.getByText("Matrix")).toBeVisible();
  await page.getByText("About this model", { exact: true }).click();
  for (const limit of limits) await expect.element(page.getByText(limit)).toBeVisible();
});
