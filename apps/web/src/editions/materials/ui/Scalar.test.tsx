import { afterEach, expect, it } from "vitest";
import { cleanup, renderThemed } from "../../../../../../packages/ui/src/testdata/render.tsx";
import { Scalar } from "./Scalar.tsx";

afterEach(cleanup);

it("keeps the full precision of the value", () => {
  const view = renderThemed(<Scalar name="potential_mean" label="Potential" value={0.1 + 0.2} unit="ε" status="accepted" />);
  const element = view.container.querySelector("[data-testid=potential_mean]")!;
  expect(element.getAttribute("data-value")).toBe("0.30000000000000004");
  expect(element.textContent).toContain("ε");
});

it("shows no number for an unavailable value", () => {
  const view = renderThemed(<Scalar name="d" label="Diffusion" value={null} unit="σ²/τ" status="unavailable" />);
  expect(view.container.textContent).toContain("Not available");
});

it("marks a dimensionless value with (1), as the column headers do", () => {
  const view = renderThemed(<Scalar name="mc_acceptance" label="Acceptance ratio" value={0.4} unit="1" status="accepted" />);
  expect(view.container.textContent).toContain("(1)");
});
