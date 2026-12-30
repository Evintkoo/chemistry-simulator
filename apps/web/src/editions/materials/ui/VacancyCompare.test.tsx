import { afterEach, expect, it } from "vitest";
import { page } from "vitest/browser";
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
  expect(element.textContent).toContain("epsilon");
});
