import { afterEach, expect, it } from "vitest";
import { page } from "vitest/browser";
import { cleanup, render } from "../../../../../../packages/ui/src/testdata/render.tsx";
import { ChargeSpinField } from "./ChargeSpinField.tsx";

afterEach(cleanup);

it("shows the count and the issue of each field and reports edits", async () => {
  const seen: unknown[] = [];
  render(<ChargeSpinField charge="1" multiplicity="3" electrons={null} onChange={(v) => seen.push(v)}
    issues={[{ path: "/charge", code: "invalid_value", message: "odd count" }, { path: "/multiplicity", code: "invalid_value", message: "not a singlet" }]} />);
  await expect.element(page.getByText("odd count")).toBeVisible();
  await expect.element(page.getByText("not a singlet")).toBeVisible();
  await expect.element(page.getByText("Electrons: —")).toBeVisible();
  await page.getByLabelText("Charge").fill("2");
  expect(seen.at(-1)).toEqual({ charge: "2", multiplicity: "3" });
});
