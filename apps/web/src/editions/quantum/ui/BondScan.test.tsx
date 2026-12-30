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
