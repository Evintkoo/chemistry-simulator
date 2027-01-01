import { afterEach, expect, it } from "vitest";
import { page } from "vitest/browser";
import { cleanup, renderThemed } from "../../../../../../packages/ui/src/testdata/render.tsx";
import { MaterialsCompareView } from "./MaterialsCompareView.tsx";
import { model } from "./testdata/compare.ts";

afterEach(cleanup);

it("shows the model's limits and offers the missing RDF", async () => {
  let computed = 0;
  const view = renderThemed(<MaterialsCompareView {...model} validity="accepted" limitations={["generic reduced LJ model"]}
    compute={{ disabledReason: null, busy: false, onCompute: () => computed++ }} onExportCsv={() => {}} onExportPng={() => {}} />);
  expect(view.container.textContent).toContain("generic reduced LJ model");
  await page.getByRole("button", { name: "Compute RDF for all runs" }).click();
  expect(computed).toBe(1);
});

it("draws the overlaid curves with their reason, saves them, and says why an RDF cannot be computed", async () => {
  const table = { x: { id: "x", label: "Step", unit: "", values: [1, 2] }, y: [{ id: "y", label: "U", unit: "", values: [1, 2] }] };
  const saved: string[] = [];
  const common = { validity: "accepted" as const, limitations: [],
    onExportCsv: (id: string, figure: string) => saved.push(`${id} ${figure} csv`), onExportPng: (id: string, figure: string) => saved.push(`${id} ${figure} png`) };
  const view = renderThemed(<MaterialsCompareView {...common} runs={["a"]} thermo={[{ id: "potential", title: "Potential energy", table }]}
    rdf={{ kind: "ready", tables: [{ attemptId: "a", title: "g(r)", table, validity: "partial", reason: "The run is partial." }] }}
    compute={{ disabledReason: null, busy: false, onCompute: () => {} }} />);
  expect(view.container.textContent).toContain("The run is partial.");
  const presses = (name: string) => [...view.container.querySelectorAll("button")].filter((b) => b.textContent === name);
  await expect.poll(() => presses("Download PNG").length).toBe(2);
  for (const name of ["Download CSV", "Download PNG"]) for (const button of presses(name)) button.click();
  expect(saved).toEqual(["a rdf csv", "a thermo csv", "a rdf png", "a thermo png"]);
  view.rerender(<MaterialsCompareView {...common} {...model} compute={{ disabledReason: "No worker", busy: false, onCompute: () => {} }} />);
  await expect.element(page.getByText("No worker")).toBeVisible();
});
