import { afterEach, expect, it } from "vitest";
import { page } from "vitest/browser";
import { cleanup, renderThemed } from "../../../../../../packages/ui/src/testdata/render.tsx";
import { SweepForm } from "./SweepForm.tsx";

afterEach(cleanup);

it("shows the reason for a disabled submit and reports edits", async () => {
  const seen: unknown[] = [];
  renderThemed(<SweepForm value={{ temperatures: "1", densities: "0.8", seeds: "1" }} errors={{}} rows={[]} blocked="Too many points"
    busy={false} onChange={(v) => seen.push(v)} onSubmit={() => seen.push("submit")} />);
  await expect.element(page.getByText("Too many points")).toBeVisible();
  await page.getByRole("button", { name: "Submit sweep" }).click({ force: true });
  await page.getByLabelText("Seeds").fill("2");
  expect(seen).toEqual([{ temperatures: "1", densities: "0.8", seeds: "2" }]);
});
