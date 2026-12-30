import { afterEach, expect, it } from "vitest";
import { page } from "vitest/browser";
import { cleanup, renderThemed } from "../../../../../../packages/ui/src/testdata/render.tsx";
import { SweepMatrix } from "./SweepMatrix.tsx";

afterEach(cleanup);

it("shows the mean at full precision, the interval only for two or more, and counts exclusions", async () => {
  const view = renderThemed(<SweepMatrix quantity="potential_mean" quantities={["potential_mean"]} onQuantity={() => {}} links={[]}
    cells={[
      { temperature: 1, density: 0.7, used: 2, excluded: [], stat: { n: 2, mean: 0.1 + 0.2, ci95: [0.25, 0.35] } },
      { temperature: 1, density: 0.8, used: 1, excluded: [{ state: "interrupted", index: 3 }], stat: { n: 1, mean: -5, ci95: null } },
    ]} />);
  await expect.element(page.getByText("1 interrupted")).toBeVisible();
  expect(view.container.querySelector("[data-testid=mean-1-0\\.7]")!.getAttribute("data-value")).toBe("0.30000000000000004");
  expect(view.container.querySelectorAll("[data-testid=interval]")).toHaveLength(1);
});
