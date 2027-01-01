import { afterEach, expect, it } from "vitest";
import { page } from "vitest/browser";
import { cleanup, render } from "../../../../../../packages/ui/src/testdata/render.tsx";
import { formProps } from "../testdata/basis.ts";
import { BasisMethodForm } from "./BasisMethodForm.tsx";

afterEach(cleanup);

it("offers the basis in words and keeps the method and catalog entry under Details", async () => {
  const { container } = render(<BasisMethodForm {...formProps} />);
  await expect.element(page.getByRole("option", { name: "Quick (STO-3G)" })).toBeInTheDocument();
  await expect.element(page.getByText("Method: RHF")).not.toBeVisible();
  await page.getByText("Details", { exact: true }).click();
  await expect.element(page.getByText("Method: RHF")).toBeVisible();
  await expect.element(page.getByText(formProps.set!.sha256)).toBeVisible();
  for (const word of ["UHF", "MP2", "DFT"]) expect(container.textContent).not.toContain(word);
});

it("does not submit while blocked", async () => {
  let submits = 0;
  render(<BasisMethodForm {...formProps} blockedReason="68 basis functions; at most 64" onSubmit={() => { submits += 1; }} />);
  await expect.element(page.getByText("68 basis functions; at most 64")).toBeVisible();
  await page.getByRole("button", { name: "Run live" }).click({ force: true });
  expect(submits).toBe(0);
});

it("asks only for the basis and folds the numerics under Advanced", async () => {
  render(<BasisMethodForm {...formProps} stage={<p>the molecule</p>} />);
  await expect.element(page.getByText("the molecule")).toBeVisible();
  await expect.element(page.getByLabelText("Basis", { exact: true })).toBeVisible();
  await expect.element(page.getByLabelText("Integral provider")).not.toBeVisible();
  await page.getByText("Advanced", { exact: true }).click();
  await expect.element(page.getByLabelText("Integral provider")).toBeVisible();
});

it("reports every setting it changes, and shows dashes where nothing is known", async () => {
  const seen: Record<string, unknown>[] = [];
  render(<BasisMethodForm {...formProps} basisNames={["sto-3g", "cc-pvdz"]} onChange={(raw) => seen.push(raw)} />);
  await page.getByText("Advanced", { exact: true }).click();
  await page.getByLabelText("Integral provider").selectOptions("direct");
  await page.getByRole("textbox", { name: "Damping" }).fill("0.3");
  await page.getByRole("checkbox", { name: "DIIS" }).click();
  await expect.element(page.getByRole("option", { name: "cc-pvdz" })).toBeInTheDocument();
  expect(seen.map((r) => [r.provider, r.damping, r.diis])).toEqual([
    ["direct", formProps.raw.damping, formProps.raw.diis], [formProps.raw.provider, "0.3", formProps.raw.diis], [formProps.raw.provider, formProps.raw.damping, !formProps.raw.diis],
  ]);
  cleanup();
  render(<BasisMethodForm {...formProps} set={null} aoCount={null} nOcc={null} eri={null} memoryMib={null}
    issues={[{ path: "/scf/damping", code: "x", message: "Too much" }]} />);
  await page.getByText("Details", { exact: true }).click();
  await expect.poll(() => document.body.textContent).toContain("—");
  await expect.element(page.getByRole("list", { name: "Problems" })).toHaveTextContent("Too much");
});

it("shows a dash for counts that cannot be told for a known basis", async () => {
  render(<BasisMethodForm {...formProps} aoCount={null} nOcc={null} />);
  await page.getByText("Details", { exact: true }).click();
  await expect.element(page.getByRole("group", { name: "Basis functions (AO)" }).or(page.getByText("Basis functions (AO)"))).toBeVisible();
  await expect.poll(() => document.body.textContent).toMatch(/Occupied orbitals\s*—/);
});
