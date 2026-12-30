import { afterEach, expect, test } from "vitest";
import { page, userEvent } from "vitest/browser";
import { cleanup, renderThemed } from "../testdata/render.tsx";
import { RunTemplate } from "./RunTemplate.tsx";

afterEach(cleanup);

const views = [
  { id: "status", label: "Status", content: <p>Sampling</p> },
  { id: "data", label: "Data", content: <p>Values</p> },
];

test.each([360, 768, 1024, 1440])("at %s px shows only the chosen view", async (width) => {
  await page.viewport(width, 800);
  const { container } = renderThemed(<RunTemplate heading="Run" status="Running" views={views} view="status" onView={() => {}} />);
  expect(container.textContent).toContain("Sampling");
  expect(container.textContent).not.toContain("Values");
  expect(document.documentElement.scrollWidth).toBeLessThanOrEqual(window.innerWidth);
});

test("arrow keys move to the next view", async () => {
  const seen: string[] = [];
  const { container } = renderThemed(<RunTemplate heading="Run" status={null} views={views} view="status" onView={(id) => seen.push(id)} />);
  container.querySelector<HTMLElement>('[role="tab"]')!.focus();
  await userEvent.keyboard("{ArrowRight}");
  await expect.poll(() => seen).toEqual(["data"]);
});
