import { afterEach, expect, it } from "vitest";
import { page } from "vitest/browser";
import { cleanup, render } from "../../../../../../packages/ui/src/testdata/render.tsx";
import { energyViewProps, run } from "../testdata/scf.ts";
import { EnergyRunView } from "./EnergyRunView.tsx";

afterEach(cleanup);

it("shows energies, basis and limitations of a converged run", async () => {
  render(<EnergyRunView {...energyViewProps} />);
  await expect.element(page.getByTestId("e_total")).toHaveAttribute("data-value", "-1.11");
  await expect.element(page.getByText("basis STO-3G", { exact: false })).toBeVisible();
  await expect.element(page.getByText("Finite STO-3G or 6-31G basis", { exact: false })).toBeVisible();
  // The engine's short phrases say what the sentences say, so they are not listed again.
  expect(page.getByText("finite basis", { exact: true }).query()).toBeNull();
  expect(page.getByRole("region", { name: "Limitations of this run" }).query()).toBeNull();
});

it("shows no energy and no orbital of a nonconverged run", async () => {
  render(<EnergyRunView {...energyViewProps} run={{ ...run, state: "nonconverged", validity: "partial" }} />);
  await expect.element(page.getByText("Not converged", { exact: false }).first()).toBeVisible();
  expect(page.getByTestId("e_total").query()).toBeNull();
  expect(page.getByRole("group", { name: /Orbital energies/ }).query()).toBeNull();
});

it("runs again only when the gate allows it", async () => {
  let runs = 0;
  render(<EnergyRunView {...energyViewProps} gate={{ enabled: false, reason: "Server not reachable" }} onRunAgain={() => { runs += 1; }} />);
  await page.getByRole("button", { name: "Run again" }).click({ force: true });
  expect(runs).toBe(0);
});
