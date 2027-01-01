import { afterEach, expect, it } from "vitest";
import { page, userEvent } from "vitest/browser";
import type { ComparisonResponse } from "@bstudio/contracts";
import { comparison } from "../../../../../../tests/web/fixtures.ts";
import { cleanup, render } from "../../../../../../packages/ui/src/testdata/render.tsx";
import { CompareBoard, type CompareBoardProps } from "./CompareBoard.tsx";

afterEach(cleanup);

const none = () => {};
const candidates = [
  { id: "r1", simulation: "Crystal", line: "T 1.4" },
  { id: "r2", simulation: "Crystal", line: "T 2" },
  { id: "r3", simulation: "Gas", line: "T 2.5" },
];
const base: CompareBoardProps = {
  candidates, chosen: ["r1", "r2"], names: ["A", "B"], result: null, differences: [], compared: "yes", setupOf: (id) => <span>{id} </span>,
  refused: [], allowable: false, unfit: [], extra: <p>Extra</p>, exportLink: <a href="#z">Download</a>, onOlder: null,
  onToggle: none, onAnyway: none, onExport: none,
};
const board = (over: Partial<CompareBoardProps> = {}) => <CompareBoard {...base} {...over} />;

// A mean with its error, a number only one run has, and a setting that is not one of the key results.
const result: ComparisonResponse = {
  ...comparison,
  series: comparison.series.map((s, i) => ({
    ...s,
    summary: {
      temperature_mean: { value: 1.19 + i / 100, units: "epsilon/kB" },
      temperature_stderr: { value: 0.0021, units: "epsilon/kB" },
      e_total: { value: -900 - i, units: "epsilon" },
      acceptance_ratio: i === 0 ? { value: 0.5, units: "1" } : undefined,
      steps_done: { value: 100, units: "1" },
    },
  })) as unknown as ComparisonResponse["series"],
};

it("asks for a second run, opening the list when there is one", async () => {
  const toggled: string[] = [];
  render(board({ chosen: ["r1"], names: ["A"], onToggle: (id) => toggled.push(id), onOlder: () => toggled.push("older") }));
  await expect.element(page.getByRole("dialog", { name: "Add runs" })).toBeVisible();
  await userEvent.click(page.getByRole("checkbox", { name: /T 2\.5/ }));
  await userEvent.fill(page.getByRole("searchbox", { name: "Search" }), "crys");
  await expect.poll(() => page.getByRole("checkbox").elements().length).toBe(2);
  await userEvent.click(page.getByRole("button", { name: "Show older runs" }));
  await userEvent.click(page.getByRole("button", { name: "Done" }));
  expect(toggled).toEqual(["r3", "older"]);
  await expect.element(page.getByText("Choose two or more runs to see what differs.")).toBeVisible();
});

it("says while the runs are read, and when there are none", async () => {
  const view = render(board({ candidates: null, chosen: [] , names: [] }));
  await userEvent.click(page.getByRole("button", { name: "+ Add run" }));
  await expect.element(page.getByRole("dialog").getByText("Loading")).toBeInTheDocument();
  view.rerender(board({ candidates: [], chosen: [], names: [] }));
  await expect.element(page.getByText("No finished runs yet. Run a simulation first.")).toBeVisible();
});

it("removes a run by its chip and stops choosing at sixteen", async () => {
  const toggled: string[] = [];
  const many = Array.from({ length: 16 }, (_, i) => `x${i}`);
  render(board({ chosen: many, names: [], onToggle: (id) => toggled.push(id) }));
  await userEvent.click(page.getByRole("button", { name: "Remove A · Run" }));
  await userEvent.click(page.getByRole("button", { name: "+ Add run" }));
  await expect.element(page.getByRole("checkbox", { name: /T 2\.5/ })).toBeDisabled();
  expect(toggled).toEqual(["x0"]);
});

it("says why runs cannot be compared, and offers to compare anyway only where it helps", async () => {
  const seen: string[] = [];
  const view = render(board({ refused: ["different models"], allowable: true, onAnyway: () => seen.push("anyway") }));
  await userEvent.click(page.getByRole("button", { name: "Compare anyway" }));
  expect(seen).toEqual(["anyway"]);
  view.rerender(board({ refused: ["only accepted runs can be compared"] }));
  await expect.element(page.getByText("These runs cannot be compared.")).toBeVisible();
  expect(page.getByRole("button", { name: "Compare anyway" }).query()).toBeNull();
  view.rerender(board({ unfit: ["Run A failed."] }));
  await expect.element(page.getByText("Remove it, or run it again.")).toBeVisible();
  view.rerender(board());
  await expect.element(page.getByText("Comparing")).toBeInTheDocument();
});

it("shows what differs and the key results with their errors and difference, and all numbers on request", async () => {
  const seen: string[] = [];
  const differences = [{ path: "/sampler/dt", values: [0.002, null] }, { path: "/structure/atoms", values: [{}, {}] }];
  render(board({ result, differences, onExport: () => seen.push("export") }));
  const differs = document.querySelector('table[aria-label="What differs"]')!.textContent!;
  for (const part of ["0.002", "not set", "differs"]) expect(differs).toContain(part);
  const results = () => document.querySelector('table[aria-label="Results"]')!.textContent!;
  expect(results()).toContain("± 0.0021");
  expect(results()).toContain("Difference");
  expect(results()).not.toContain("Steps done");
  await userEvent.click(page.getByRole("button", { name: "All numbers" }));
  await expect.poll(results).toContain("Steps done");
  expect(results()).toContain("Not available");
  await userEvent.click(page.getByRole("button", { name: "Key numbers only" }));
  await userEvent.click(page.getByRole("button", { name: "Export comparison" }));
  expect(seen).toEqual(["export"]);
  await expect.element(page.getByRole("link", { name: "Download" })).toBeVisible();
});

it("calls runs identical only when every setup was read", async () => {
  const three = { ...result, series: [...result.series, result.series[0]!] };
  const view = render(board({ result: three, chosen: ["r1", "r2", "r3"], names: ["A", "B", "C"] }));
  await expect.element(page.getByText("The settings are identical.")).toBeVisible();
  expect(document.querySelector('table[aria-label="Results"]')!.textContent).not.toContain("Difference");
  view.rerender(board({ result, compared: "reading" }));
  await expect.element(page.getByText("Reading the setups…")).toBeVisible();
  expect(page.getByText("The settings are identical.").query()).toBeNull();
  view.rerender(board({ result, compared: "failed" }));
  await expect.element(page.getByText("Some setups could not be read, so differences in the atoms may be missing.")).toBeVisible();
});

it("says of a mean that rests on too few blocks that it is still settling", async () => {
  const short = { ...result, series: result.series.map((s) => ({ ...s, summary: { temperature_mean: { value: 1, units: "epsilon/kB" }, temperature_blocks: { value: 2, units: "1" } } })) };
  render(board({ result: short }));
  await expect.element(page.getByText("Still settling: run longer for a reliable average").first()).toBeVisible();
});
