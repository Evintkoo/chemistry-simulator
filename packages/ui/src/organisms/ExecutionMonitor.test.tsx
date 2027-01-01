import { afterEach, expect, test } from "vitest";
import { userEvent } from "vitest/browser";
import { cleanup, renderThemed } from "../testdata/render.tsx";
import { monitor } from "../testdata/organisms.ts";
import { ExecutionMonitor } from "./ExecutionMonitor.tsx";

afterEach(cleanup);

const button = (root: ParentNode, name: string) => [...root.querySelectorAll("button")].find((b) => b.textContent === name);

test("unknown progress has no percentage and events are ordered once", () => {
  const { container } = renderThemed(<ExecutionMonitor {...monitor} />);
  expect(container.textContent).not.toContain("%");
  expect([...container.querySelectorAll("ol li")].map((li) => li.textContent)).toEqual(["Equilibrating", "Sampling"]);
});

test("offers only the allowed controls", async () => {
  const calls: string[] = [];
  const { container } = renderThemed(
    <ExecutionMonitor {...monitor} state="cancelled" canCancel={false} canResume denyReason="Retry is not available" onResume={() => calls.push("resume")} />,
  );
  expect([...container.querySelectorAll("button")].map((b) => b.textContent)).toEqual(["Resume"]);
  expect(container.textContent).toContain("Retry is not available");
  await userEvent.click(button(container, "Resume")!);
  expect(calls).toEqual(["resume"]);
});

test("a run that may be retried offers it", async () => {
  const calls: string[] = [];
  const { container } = renderThemed(<ExecutionMonitor {...monitor} canCancel={false} canRetry canResume={false} onRetry={() => calls.push("retry")} />);
  await userEvent.click(button(container, "Retry")!);
  expect(calls).toEqual(["retry"]);
});
