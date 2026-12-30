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
