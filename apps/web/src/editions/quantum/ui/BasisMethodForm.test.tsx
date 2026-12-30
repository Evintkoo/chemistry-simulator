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
