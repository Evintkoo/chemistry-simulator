import { afterEach, expect, it } from "vitest";
import { cleanup, renderThemed } from "../../../../../../packages/ui/src/testdata/render.tsx";
import { ThermoResultsPanel } from "./ThermoResultsPanel.tsx";
import { mc, md, summary } from "./testdata/thermo.ts";

afterEach(cleanup);

const panel = (table: typeof md) =>
  renderThemed(<ThermoResultsPanel table={table} summary={summary} validity="accepted" limitations={[]}
    onExportCsv={() => {}} onExportPng={() => {}} />).container;
const shown = (c: HTMLElement, name: string) => c.querySelector(`[data-testid="${name}"]`)?.getAttribute("data-value");

it("shows mean, standard error, tau_int and blocks, and says when the error is missing", () => {
  const c = panel(md);
  expect(["potential_mean", "potential_stderr", "potential_tau_int", "potential_blocks"].map((n) => shown(c, n)))
    .toEqual(["-4.75", "0.25", "1.5", "32"]);
  expect(c.textContent).toContain("Temperature: uncertainty not available");
  expect([shown(c, "potential_last"), shown(c, "total_last")]).toEqual(["-4.5", "-3"]);
});

it("has no time, momentum or kinetic energy for Monte Carlo", () => {
  expect(panel(mc).textContent).not.toMatch(/time|momentum|kinetic|velocity/i);
});
