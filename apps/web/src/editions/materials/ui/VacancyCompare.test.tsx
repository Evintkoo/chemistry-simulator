import { afterEach, expect, it } from "vitest";
import { page } from "vitest/browser";
import type { ValidityState } from "@bstudio/contracts";
import { cleanup, renderThemed } from "../../../../../../packages/ui/src/testdata/render.tsx";
import { VacancyCompare, type VacancyCompareProps } from "./VacancyCompare.tsx";

afterEach(cleanup);

const props: VacancyCompareProps = {
  runs: [], displacements: [], formation: { kind: "none" }, blocked: null, busy: false,
  onCompute: () => {}, onCsv: () => {}, onPng: () => {},
};

it("shows no energy element and the reason while the pair is not ready", async () => {
  const view = renderThemed(<VacancyCompare {...props} blocked="Relaxation did not converge (vacancy)" />);
  await expect.element(page.getByText("Relaxation did not converge (vacancy)")).toBeVisible();
  expect(view.container.querySelector("[data-testid=vacancy_formation_energy]")).toBeNull();
});

it("shows the engine's energy at full precision in epsilon", () => {
  const view = renderThemed(<VacancyCompare {...props} formation={{ kind: "ready", energy: 0.1 + 0.2, maxDisplacement: 0.01 }} />);
  const element = view.container.querySelector("[data-testid=vacancy_formation_energy]")!;
  expect(element.getAttribute("data-value")).toBe("0.30000000000000004");
  expect(element.textContent).toContain("ε");
});

it("gives displacements the worst validity of the two relaxations, with the reason", async () => {
  const run = (title: string, validity: ValidityState) =>
    ({ title, attemptId: title, validity, limitations: [], trace: null, geometry: null, viewport: null });
  renderThemed(<VacancyCompare {...props} runs={[run("Pristine", "accepted"), run("Vacancy", "nonconverged")]}
    displacements={[{ id: 1, distance: 1, displacement: 0.2 }]} />);
  await expect.element(page.getByText("The vacancy relaxation is not converged.")).toBeVisible();
  await expect.element(page.getByRole("table", { name: /^Displacements.*Not converged/ })).toBeVisible();
});

it("shows both crystals side by side first and folds the traces and tables", async () => {
  const run = (title: string) => ({ title, attemptId: title, validity: "accepted" as const, limitations: [],
    trace: null, geometry: { x: { id: "id", label: "id", unit: "", values: [1] }, y: [] }, viewport: <p>{`${title} crystal`}</p> });
  const view = renderThemed(<VacancyCompare {...props} runs={[run("Pristine"), run("Vacancy")]} />);
  await expect.element(page.getByText("Pristine crystal")).toBeVisible();
  await expect.element(page.getByText("Vacancy crystal")).toBeVisible();
  expect(view.container.querySelector(".vacancy-pair")!.children).toHaveLength(2);
  expect([...view.container.querySelectorAll("details")].map((d) => d.open)).toEqual([false, false]);
});
