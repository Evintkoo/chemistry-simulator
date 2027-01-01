import { afterEach, expect, it } from "vitest";
import { page } from "vitest/browser";
import { cleanup, render } from "../../../../../../packages/ui/src/testdata/render.tsx";
import { differing } from "../testdata/compare.ts";
import { CompareView } from "./CompareView.tsx";

afterEach(cleanup);

it("has its heading while loading", async () => {
  render(<CompareView names={[]} data={{ state: "loading" }} onReload={() => {}} />);
  await expect.element(page.getByRole("heading", { level: 2, name: "Comparison" })).toBeVisible();
});

it("names different models and shows each energy in hartree", async () => {
  const { container } = render(<CompareView names={["A", "B"]} data={{ state: "ready", value: differing }} onReload={() => {}} />);
  await expect.element(page.getByRole("heading", { name: "Different models: not a numerical error" })).toBeVisible();
  expect(container.querySelector('tr[data-run="run2"] [data-value]')!.getAttribute("data-value")).toBe("-1.3");
  expect(container.textContent).not.toMatch(/UHF|MP2|DFT|excitation|band gap/);
});

it("shows a dash and no acceptance for a run without an energy", async () => {
  const rows = [{ ...differing.rows[0]!, eTotal: null }];
  const { container } = render(<CompareView names={["A"]} data={{ state: "ready", value: { ...differing, rows, modelsDiffer: false } }} onReload={() => {}} />);
  await expect.element(page.getByText("—", { exact: true })).toBeVisible();
  expect(container.querySelector('tr[data-run="run1"]')!.textContent).toContain("Not available");
});
