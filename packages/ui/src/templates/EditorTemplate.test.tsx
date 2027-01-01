import { afterEach, expect, test } from "vitest";
import { page, userEvent } from "vitest/browser";
import { cleanup, renderThemed } from "../testdata/render.tsx";
import { EditorTemplate } from "./EditorTemplate.tsx";

afterEach(cleanup);

test.each([360, 768, 1024, 1440])("at %s px the slots show without sideways scroll", async (width) => {
  await page.viewport(width, 800);
  const { container } = renderThemed(<EditorTemplate heading="Structure" toolbar="Toolbar" viewport={<p>View</p>} table={<p>Table</p>} />);
  for (const text of ["Structure", "Toolbar", "View", "Table"]) expect(container.textContent).toContain(text);
  const fullScreen = container.querySelector(".ui-phone-only")!;
  expect(getComputedStyle(fullScreen).display === "none").toBe(width >= 768);
  expect(document.documentElement.scrollWidth).toBeLessThanOrEqual(window.innerWidth);
});

test("on a phone the viewport can fill the screen", async () => {
  await page.viewport(360, 800);
  const { container } = renderThemed(<EditorTemplate heading="Structure" toolbar={null} viewport={<p>View</p>} table={<p>Table</p>} />);
  await userEvent.click(container.querySelector(".ui-phone-only")!);
  await expect.poll(() => document.fullscreenElement?.className ?? "").toBe("ui-viewport-slot");
  await document.exitFullscreen();
});
