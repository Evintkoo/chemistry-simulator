import { afterEach, expect, test } from "vitest";
import { cleanup, renderThemed } from "../testdata/render.tsx";
import { Progress } from "./Progress.tsx";

afterEach(cleanup);

test("unknown progress has no value", () => {
  const bar = renderThemed(<Progress label="Run" value={null} />).container.querySelector('[role="progressbar"]')!;
  expect(bar.hasAttribute("aria-valuenow")).toBe(false);
});

test("a known fraction is exposed", () => {
  const bar = renderThemed(<Progress label="Run" value={0.25} />).container.querySelector('[role="progressbar"]')!;
  expect(bar.getAttribute("aria-valuenow")).toBe("0.25");
  expect(bar.getAttribute("aria-label")).toBe("Run");
});
