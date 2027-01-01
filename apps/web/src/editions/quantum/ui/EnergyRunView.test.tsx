import { afterEach, expect, it } from "vitest";
import { page } from "vitest/browser";
import { cleanup, render } from "../../../../../../packages/ui/src/testdata/render.tsx";
import { energyViewProps, run } from "../testdata/scf.ts";
import { EnergyRunView, runGate } from "./EnergyRunView.tsx";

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

const saved: string[] = [];
const keep = (e: MouseEvent) => {
  const link = e.target as HTMLAnchorElement;
  if (link.download) { saved.push(link.download); e.preventDefault(); }
};
const data = energyViewProps.data as { state: "ready"; value: { list: { manifest: { summary: object; limitations: string[] }; config: object }; orbitalEnergies: unknown } };

it("saves the orbitals as a table and a figure, and lists a limit no sentence says", async () => {
  document.addEventListener("click", keep, true);
  const value = { ...data.value, orbitalEnergies: new Float64Array([-0.58, 0.67]),
    list: { ...data.value.list, manifest: { ...data.value.list.manifest, limitations: ["no d shells"] } } };
  render(<EnergyRunView {...energyViewProps} data={{ ...data, value } as never} />);
  await expect.poll(() => page.getByRole("region", { name: "Limitations of this run" }).query()?.textContent).toContain("no d shells");
  for (const button of page.getByRole("button", { name: /CSV|PNG/ }).elements()) (button as HTMLElement).click();
  await expect.poll(() => saved.length).toBeGreaterThanOrEqual(3);
  expect(saved.every((name) => name.startsWith(run.id))).toBe(true);
  document.removeEventListener("click", keep, true);
});

it("shows a failed read, waits for the run and copes with a run that stored little", async () => {
  const error = { code: "integrity" as const, status: 500, traceId: "tr", message: "m", recoverable: false, issues: [] };
  const view = render(<EnergyRunView {...energyViewProps} data={{ state: "error", error }} />);
  await expect.element(page.getByText("integrity")).toBeVisible();
  view.rerender(<EnergyRunView {...energyViewProps} run={{ ...run, state: "running", validity: null }} />);
  await expect.element(page.getByText("Energies appear when the run has finished.")).toBeVisible();
  view.rerender(<EnergyRunView {...energyViewProps} data={{ state: "loading" }} />);
  await expect.element(page.getByText("Loading")).toBeInTheDocument();
  const { n_occupied: _, ...summary } = data.value.list.manifest.summary as Record<string, unknown>;
  view.rerender(<EnergyRunView {...energyViewProps} data={{ ...data, value: { ...data.value, orbitalEnergies: new Float64Array([-0.5]), list: { ...data.value.list, manifest: { ...data.value.list.manifest, summary } } } } as never} />);
  await expect.element(page.getByRole("group", { name: "Orbital energies and occupancy" })).toBeVisible();
  view.rerender(<EnergyRunView {...energyViewProps} data={{ ...data, value: { ...data.value, list: { manifest: null, config: {}, artifacts: [] } } } as never} />);
  await expect.poll(() => page.getByRole("region", { name: "Nuclei" }).query()).toBeNull();
});

it("gates a new run on the capabilities once they are read", () => {
  expect(runGate(undefined, { status: "live", lastConfirmedAt: 0 })).toEqual({ enabled: false, reason: "Loading" });
});
