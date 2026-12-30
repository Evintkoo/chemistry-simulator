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
  expect(view.container.querySelector("details")!.open).toBe(false);
});
