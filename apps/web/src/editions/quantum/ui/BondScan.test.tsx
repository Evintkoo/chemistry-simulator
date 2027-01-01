import { afterEach, expect, it } from "vitest";
import { page, userEvent } from "vitest/browser";
import { cleanup, render } from "../../../../../../packages/ui/src/testdata/render.tsx";
import { scan } from "../testdata/study.ts";
import { BondScan } from "./BondScan.tsx";

afterEach(cleanup);

it("leaves a failed point without a value, counts it and writes an empty CSV cell", async () => {
  const downloads: [Blob, string][] = [];
  const { container } = render(<BondScan {...scan} relativeTo="none" onRelativeTo={() => {}} onDownload={(blob, ext) => { downloads.push([blob, ext]); }} />);
  await expect.element(page.getByText("1 excluded")).toBeVisible();
  expect(container.querySelector('tr[data-point="5"] td[data-column="energy"]')!.textContent).toBe("—");
  expect(container.querySelector('tr[data-point="3"] td[data-column="energy"] [data-value]')!.getAttribute("data-value")).toBe("-1.11");
  await userEvent.click(page.getByRole("button", { name: "Download CSV" }));
  const [blob, ext] = downloads[0]!;
  expect(ext).toBe("csv");
  expect((await blob.text()).split("\r\n")[5]).toBe("2.83,");
});

it("asks for relative energies", async () => {
  const chosen: string[] = [];
  render(<BondScan {...scan} relativeTo="none" onRelativeTo={(to) => { chosen.push(to); }} onDownload={() => {}} />);
  await userEvent.click(page.getByLabelText("Energies relative to the lowest point"));
  expect(chosen).toContain("minimum");
});

it("puts the molecule at the chosen distance beside the curve, and folds the table", async () => {
  const view = render(<BondScan {...scan} relativeTo="none" onRelativeTo={() => {}} onDownload={() => {}} />);
  // The point of lowest energy is shown first; the slider moves along the distances.
  const distance = page.getByRole("group", { name: "Distance" });
  const lowest = await distance.element().textContent;
  await expect.element(page.getByRole("region", { name: "Molecule at the chosen distance" })).toBeVisible();
  await page.getByRole("slider", { name: "Frame" }).fill("0");
  await expect.poll(() => distance.element().textContent).not.toBe(lowest);
  // The farthest point did not converge: its badge says so.
  await page.getByRole("slider", { name: "Frame" }).fill("4");
  await expect.poll(() => view.container.querySelector(".scan-numbers")!.textContent).toContain("Not converged");
  expect(view.container.querySelector("details")!.open).toBe(false);
});

it("shows no number for a point that may not be trusted, and relative energies can be turned off", async () => {
  const chosen: string[] = [];
  const saved: string[] = [];
  // The nearest point failed and has no summary; the other converged, but nobody judged it.
  const points = scan.study.points.slice(0, 2).map((p, i) => ({ ...p, attempt: { ...p.attempt, validity: null, state: i === 0 ? "failed" as const : "succeeded" as const } }));
  const first = { ...scan, study: { ...scan.study, points: [points[0]!, scan.study.points[1]!] }, summaries: new Map([...scan.summaries].slice(1)) };
  const view = render(<BondScan {...first} relativeTo="minimum" onRelativeTo={(to) => { chosen.push(to); }} onDownload={(_, ext) => { saved.push(ext); }} />);
  await page.getByRole("slider", { name: "Frame" }).fill("0");
  await expect.element(page.getByText("Not trusted, so not shown")).toBeVisible();
  expect(view.container.querySelector('tr[data-point="1"] td[data-column="iterations"]')!.textContent).toBe("—");
  await userEvent.click(page.getByLabelText("Energies relative to the lowest point"));
  expect(chosen).toEqual(["none"]);
  await userEvent.click(page.getByRole("button", { name: "Download PNG" }));
  await expect.poll(() => saved).toEqual(["png"]);
  view.rerender(<BondScan {...first} study={{ ...first.study, points }} relativeTo="none" onRelativeTo={() => {}} onDownload={() => {}} />);
  await expect.element(page.getByRole("slider", { name: "Frame" })).toBeVisible();
  view.rerender(<BondScan {...first} study={{ ...first.study, points: [] }} relativeTo="none" onRelativeTo={() => {}} onDownload={() => {}} />);
  await expect.element(page.getByText("This study has no points.")).toBeVisible();
  expect(page.getByRole("group", { name: "Distance" }).query()).toBeNull();
});
