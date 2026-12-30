import { afterEach, expect, it } from "vitest";
import { page } from "vitest/browser";
import { cleanup, renderThemed } from "../../../../../../packages/ui/src/testdata/render.tsx";
import { AnalysisPanel, type AnalysisPanelProps } from "./AnalysisPanel.tsx";
import { msd } from "./testdata/analysis.ts";

afterEach(cleanup);

const props: AnalysisPanelProps = {
  kind: "msd", state: { kind: "ready", value: msd }, validity: "accepted", limitations: [], onExportCsv: () => {}, onExportPng: () => {},
};

it("shows the failure code", async () => {
  renderThemed(<AnalysisPanel {...props} state={{ kind: "failed", code: "non_finite" }} />);
  await expect.element(page.getByRole("alert")).toHaveTextContent("The analysis failed: non_finite");
});

it.each([
  [{ kind: "not_computed" }, "Not computed."],
  [{ kind: "unavailable", reason: "no frames" }, "Not available: no frames"],
] as const)("says %o without a number", (state, words) => {
  const view = renderThemed(<AnalysisPanel {...props} state={state} />);
  expect(view.container.textContent).toContain(words);
  expect(view.container.querySelector("[data-value]")).toBeNull();
});

it("shows the reason instead of a diffusion value", () => {
  const view = renderThemed(<AnalysisPanel {...props} diffusion={{ reason: "fewer than 100 frames or a fit window under 10 lags" }} />);
  expect(view.container.textContent).toContain("Not available: fewer than 100 frames");
  expect(view.container.querySelector('[data-testid="diffusion"]')).toBeNull();
});

it("shows the four diffusion values", () => {
  const view = renderThemed(<AnalysisPanel {...props} diffusion={{ value: 2, stderr: 0.1, lo: 1.7, hi: 2.3 }} />);
  expect(Array.from(view.container.querySelectorAll("[data-value]"), (e) => e.getAttribute("data-value"))).toEqual(["2", "0.1", "1.7", "2.3"]);
});
