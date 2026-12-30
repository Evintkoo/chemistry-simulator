import { afterEach, expect, it } from "vitest";
import { page } from "vitest/browser";
import { cleanup, renderThemed } from "../../../../../../packages/ui/src/testdata/render.tsx";
import { TrajectoryViewport, type TrajectoryViewportProps } from "./TrajectoryViewport.tsx";
import { positions, scene } from "./testdata/frame.ts";

afterEach(cleanup);

const calls: unknown[] = [];
const props: TrajectoryViewportProps = {
  scene, positions, validity: "accepted", selectedIds: [], unwrapped: false, mode: "euclidean", distance: null,
  onSelect: (ids) => calls.push(ids), onUnwrap: (v) => calls.push(v), onMode: (m) => calls.push(m),
  onExportCsv: () => calls.push("csv"), onExportTable: () => calls.push("table"), onExportPng: () => calls.push("png"),
};

it("selects atoms by id, toggles unwrap and mode, and exports", async () => {
  calls.length = 0;
  renderThemed(<TrajectoryViewport {...props} />);
  await page.getByLabelText("First atom").fill("2");
  await page.getByRole("checkbox", { name: "Unwrap positions" }).click();
  await page.getByLabelText("Distance mode").selectOptions("minimum_image");
  await page.getByRole("button", { name: "Export frame CSV" }).click();
  await page.getByRole("button", { name: "Export frame PNG" }).click();
  expect(calls).toEqual([[2], true, "minimum_image", "csv", "png"]);
});

it("shows the measured distance with its full value and validity", async () => {
  const view = renderThemed(<TrajectoryViewport {...props} selectedIds={[1, 2]} distance={Math.SQRT2} validity="partial" />);
  expect(view.container.querySelector('[data-testid="distance"]')?.getAttribute("data-value")).toBe(String(Math.SQRT2));
  expect(view.container.textContent).toContain("Partial");
  await expect.element(page.getByLabelText("Second atom")).toHaveValue("2");
});
