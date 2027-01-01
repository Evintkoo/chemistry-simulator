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

it("says which values are no numbers, and saves a chart under its name", async () => {
  const table = { x: md.x, y: md.y.map((c) => (c.id === "potential" ? { ...c, values: [Number.NaN, -4.5] } : c.id === "total" ? { ...c, values: [-3, null] } : c)) };
  const saved: string[] = [];
  const view = renderThemed(<ThermoResultsPanel table={table} summary={summary} validity="accepted" limitations={[]}
    onExportCsv={(figure) => saved.push(`${figure} csv`)} onExportPng={(figure) => saved.push(`${figure} png`)} />);
  expect(view.container.textContent).toContain("potential: 1 non-finite values are drawn as gaps");
  expect(view.container.querySelector('[data-testid="total_last"]')).toBeNull();
  const presses = (name: string) => [...view.container.querySelectorAll("button")].filter((b) => b.textContent === name);
  await expect.poll(() => presses("Download PNG").length).toBeGreaterThan(0);
  presses("Download CSV")[0]!.click();
  presses("Download PNG")[0]!.click();
  expect(saved).toEqual(["energy csv", "energy png"]);
});
