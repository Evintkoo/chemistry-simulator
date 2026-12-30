import { afterEach, expect, it } from "vitest";
import { page } from "vitest/browser";
import { cleanup, renderThemed } from "../../../../../../packages/ui/src/testdata/render.tsx";
import { MaterialsCompareView } from "./MaterialsCompareView.tsx";
import { model } from "./testdata/compare.ts";

afterEach(cleanup);

it("shows summaries with units, differences, and offers the missing RDF", async () => {
  let computed = 0;
  const view = renderThemed(<MaterialsCompareView {...model} validity="accepted" limitations={["generic reduced LJ model"]}
    compute={{ disabledReason: null, busy: false, onCompute: () => computed++ }} onExportCsv={() => {}} onExportPng={() => {}} />);
  expect(view.container.querySelector('[data-testid="temperature_mean:a"]')?.getAttribute("data-value")).toBe("1.19");
  expect(view.container.textContent).toContain("Not available");
  expect(view.container.textContent).toContain("/sampler/dt");
  expect(view.container.textContent).toContain("generic reduced LJ model");
  await page.getByRole("button", { name: "Compute RDF for all runs" }).click();
  expect(computed).toBe(1);
});
