import { afterEach, expect, it } from "vitest";
import { page } from "vitest/browser";
import { cleanup, renderThemed } from "../../../../../../packages/ui/src/testdata/render.tsx";
import { starterMc, starterNve } from "../model/templates.ts";
import { LJRecipeForm, type LJRecipeFormProps } from "./LJRecipeForm.tsx";

afterEach(cleanup);

const props: LJRecipeFormProps = {
  value: starterNve, issues: [], submitting: false, blockedReason: null, validated: null,
  estimate: { loading: false, estimate: null, warnings: [] },
  onChange: () => {}, onTemplate: () => {}, onValidate: () => {}, onSubmit: () => {},
};

it("shows moves and no timestep for Monte Carlo", async () => {
  const view = renderThemed(<LJRecipeForm {...props} value={starterMc} />);
  await expect.element(page.getByLabelText("Moves", { exact: true })).toBeVisible();
  expect(view.container.textContent).not.toMatch(/Timestep|Time\b|Verlet skin/);
});

it("shows an issue at its field and blocks Run", async () => {
  const message = "cutoff + skin exceeds half the shortest box side";
  renderThemed(<LJRecipeForm {...props} issues={[{ path: "/model/cutoff", code: "invalid_value", message }]} />);
  await expect.element(page.getByLabelText("Cutoff (σ)")).toHaveAttribute("aria-invalid", "true");
  await expect.element(page.getByRole("button", { name: "Run live" })).toHaveAttribute("aria-disabled", "true");
});
