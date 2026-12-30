import { afterEach, expect, it } from "vitest";
import { page } from "vitest/browser";
import { cleanup, render } from "../../../../../../packages/ui/src/testdata/render.tsx";
import { EnergyResults } from "./EnergyResults.tsx";

afterEach(cleanup);

it("shows each value in full with its unit", async () => {
  render(<EnergyResults validity="accepted" energies={[{ id: "e_total", value: -1.1167143251, unit: "hartree" }]}
    checks={[{ id: "trace_error", value: 1e-3, ok: false }]} />);
  await expect.element(page.getByTestId("e_total")).toHaveAttribute("data-value", "-1.1167143251");
  await expect.element(page.getByTestId("e_total")).toHaveAttribute("data-unit", "hartree");
  await expect.element(page.getByText("hartree", { exact: false })).toBeVisible();
  await expect.element(page.getByText("above 1e-8")).toBeVisible();
});

it("shows no number without energies", async () => {
  render(<EnergyResults validity="nonconverged" energies={[]} checks={[]} />);
  await expect.element(page.getByText("Not converged", { exact: false })).toBeVisible();
  expect(page.getByTestId("e_total").query()).toBeNull();
});
