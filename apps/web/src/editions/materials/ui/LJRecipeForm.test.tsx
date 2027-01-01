import { afterEach, expect, it } from "vitest";
import { page, userEvent } from "vitest/browser";
import { cleanup, renderThemed } from "../../../../../../packages/ui/src/testdata/render.tsx";
import type { LjRaw } from "../model/ljForm.ts";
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

it("shows what matters and folds the rest under Advanced", async () => {
  renderThemed(<LJRecipeForm {...props} />);
  for (const label of ["Template", "Starting temperature (ε/kB)", "Steps"]) await expect.element(page.getByLabelText(label, { exact: true })).toBeVisible();
  for (const label of ["Cutoff (σ)", "Seed", "Timestep (τ)"]) await expect.element(page.getByLabelText(label, { exact: true })).not.toBeVisible();
  await page.getByText("Advanced", { exact: true }).click();
  await expect.element(page.getByLabelText("Cutoff (σ)")).toBeVisible();
});

it("sets the temperature from a preset in plain words", async () => {
  const changes: string[] = [];
  renderThemed(<LJRecipeForm {...props} onChange={(v) => changes.push(v.temperature)} />);
  await page.getByRole("radio", { name: "Hot" }).click({ force: true });
  expect(changes).toEqual(["2.5"]);
});

it("keeps Run live and Validate together, in view beside the stage and in the flow below it", async () => {
  const view = renderThemed(<LJRecipeForm {...props} />);
  const bar = view.container.querySelector(".ui-run-bar")!;
  expect([...bar.querySelectorAll("button")].map((b) => b.textContent)).toEqual(["Run live", "Validate"]);
  await page.viewport(1280, 900);
  expect(getComputedStyle(bar).position).toBe("sticky");
  // Below the stage it would float over the fields.
  await page.viewport(768, 900);
  expect(getComputedStyle(bar).position).toBe("static");
});

it("reports every choice and check box it changes", async () => {
  const changes: LjRaw[] = [];
  const view = renderThemed(<LJRecipeForm {...props} onChange={(v) => changes.push(v)} />);
  await page.getByText("Advanced", { exact: true }).click();
  await userEvent.selectOptions(page.getByLabelText("Cutoff treatment"), "truncate");
  await userEvent.selectOptions(page.getByLabelText("Neighbor search"), "direct");
  await page.getByRole("checkbox", { name: "Remove center of mass motion" }).click();
  await userEvent.selectOptions(view.container.querySelector<HTMLSelectElement>(".ui-capability select, details select")!, "truncate");
  expect(changes.map((c) => [c.cutoffMode, c.neighbors, c.removeCom]).slice(0, 3))
    .toEqual([["truncate", "verlet", true], ["force_shift", "direct", true], ["force_shift", "verlet", false]]);
  view.rerender(<LJRecipeForm {...props} value={starterMc} onChange={(v) => changes.push(v)} />);
  await page.getByRole("checkbox", { name: "Tune the move size during warmup" }).click();
  expect(changes.at(-1)!.tuneMoves).toBe(!starterMc.tuneMoves);
});
