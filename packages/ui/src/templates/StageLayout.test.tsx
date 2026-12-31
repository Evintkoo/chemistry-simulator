import { afterEach, expect, test } from "vitest";
import { page } from "vitest/browser";
import { cleanup, renderThemed } from "../testdata/render.tsx";
import { StageLayout } from "./StageLayout.tsx";

afterEach(cleanup);

test("the stage is named, dark, and larger than the panel on a wide screen", async () => {
  await page.viewport(1440, 900);
  const { container } = renderThemed(
    <StageLayout label="108 argon atoms" stage={<canvas />} overlay={{ topLeft: "Step 10" }} transport="Transport" panel="Panel" />,
  );
  const stage = container.querySelector<HTMLElement>(".ui-stage")!;
  const panel = container.querySelector<HTMLElement>('[role="group"]')!;
  expect(stage.getAttribute("aria-label")).toBe("108 argon atoms");
  expect(getComputedStyle(stage).backgroundColor).toBe("rgb(10, 16, 28)");
  expect(stage.getBoundingClientRect().width).toBeGreaterThan(panel.getBoundingClientRect().width * 2);
  expect(container.querySelector('[data-corner="topLeft"]')!.textContent).toBe("Step 10");
});

test("on a phone the panel sits under the stage without sideways scroll", async () => {
  await page.viewport(390, 800);
  const { container } = renderThemed(<StageLayout label="s" stage={<canvas />} panel="Panel" />);
  const stage = container.querySelector(".ui-stage")!.getBoundingClientRect();
  expect(container.querySelector('[role="group"]')!.getBoundingClientRect().top).toBeGreaterThanOrEqual(stage.bottom);
  expect(document.documentElement.scrollWidth).toBeLessThanOrEqual(window.innerWidth);
});

const run = (summary: string) => (
  <StageLayout label="s" stage={<canvas />} panel={<div style={{ height: 900 }}>Setup</div>} panelLabel="Setup"
    summary={summary} summaryLabel="Result" below={<div>Charts</div>} belowLabel="Charts" />
);
const box = (container: Element, label: string) => container.querySelector(`[aria-label="${label}"]`)!.getBoundingClientRect();
const groups = (container: Element) => [...container.querySelectorAll('[role="group"]')].map((g) => g.getAttribute("aria-label"));

test("wide: setup beside the stage; result and charts under the stage, at its width, however tall the setup is", async () => {
  await page.viewport(1200, 900);
  const { container } = renderThemed(run("Passed every check"));
  const [stage, setup, result, charts] = [".ui-stage", '[aria-label="Setup"]', '[aria-label="Result"]', '[aria-label="Charts"]']
    .map((s) => container.querySelector(s)!.getBoundingClientRect());
  expect(setup!.left).toBeGreaterThan(stage!.right);
  expect(setup!.top).toBe(stage!.top);
  for (const under of [result!, charts!]) expect([under.left, under.width]).toEqual([stage!.left, stage!.width]);
  expect(result!.top).toBeGreaterThan(stage!.bottom);
  expect(result!.top - stage!.bottom).toBeLessThan(24);
  expect(charts!.top - result!.bottom).toBeLessThan(24);
  expect(groups(container)).toEqual(["Setup", "Result", "Charts"]);
});

test("narrow: one column, stage, result, setup, charts, and read in that order", async () => {
  await page.viewport(700, 900);
  const { container } = renderThemed(run("Passed every check"));
  const tops = ["Result", "Setup", "Charts"].map((l) => box(container, l).top);
  expect(tops).toEqual([...tops].sort((a, b) => a - b));
  expect(groups(container)).toEqual(["Result", "Setup", "Charts"]);
  expect(document.documentElement.scrollWidth).toBeLessThanOrEqual(window.innerWidth);
});

test("the charts stay where they are when the result takes the place of the waiting note", async () => {
  await page.viewport(1200, 900);
  const view = renderThemed(run("Running"));
  const before = box(view.container, "Charts").top;
  view.rerender(run("Passed every check. Four key numbers."));
  expect(box(view.container, "Charts").top).toBe(before);
  await page.viewport(1280, 800);
});
