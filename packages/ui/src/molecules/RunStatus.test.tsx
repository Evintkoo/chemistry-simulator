import { afterEach, expect, test } from "vitest";
import { cleanup, renderThemed } from "../testdata/render.tsx";
import { RunStatus } from "./RunStatus.tsx";

afterEach(cleanup);

test("unknown progress is indeterminate and shows no percentage", () => {
  const { container } = renderThemed(<RunStatus state="running" phase="sampling" progress={null} />);
  expect(container.querySelector('[role="progressbar"]')!.hasAttribute("aria-valuenow")).toBe(false);
  expect(container.textContent).not.toContain("%");
});

test("a fraction shows as a percentage", () => {
  expect(renderThemed(<RunStatus state="running" phase={null} progress={0.25} />).container.textContent).toContain("25%");
});

test("a finished run without progress draws no bar", () => {
  expect(renderThemed(<RunStatus state="failed" phase={null} progress={null} />).container.querySelector('[role="progressbar"]')).toBeNull();
});

test("a finished run shows no progress and no phase", () => {
  for (const state of ["succeeded", "failed", "cancelled", "interrupted", "nonconverged"] as const) {
    const { container } = renderThemed(<RunStatus state={state} phase="commit" progress={0.98} />);
    expect(container.textContent).not.toContain("98%");
    expect(container.textContent).not.toContain("commit");
    expect(container.querySelector('[role="progressbar"]')).toBeNull();
    cleanup();
  }
});
