import { afterEach, expect, it } from "vitest";
import { page } from "vitest/browser";
import { attemptSucceeded } from "../../../../../../tests/web/fixtures.ts";
import { cleanup, renderThemed } from "../../../../../../packages/ui/src/testdata/render.tsx";
import type { MonitorProps } from "../../results/model/viewModels.ts";
import { VerdictPanel } from "./ResultPanels.tsx";

afterEach(cleanup);

const panel = (state: "succeeded" | "failed", monitor: Partial<MonitorProps>) => {
  const pressed: string[] = [];
  renderThemed(<VerdictPanel snapshot={{ ...attemptSucceeded, state }} monitor={{ denyReason: null, ...monitor } as MonitorProps}
    onRetry={() => pressed.push("retry")} onAgain={() => pressed.push("again")} onResume={() => {}} onSettings={() => {}} />);
  return pressed;
};

it("runs a finished run again, which is not a retry", async () => {
  const pressed = panel("succeeded", { canRetry: false });
  await page.getByRole("button", { name: "Run again" }).click();
  expect(pressed).toEqual(["again"]);
  expect(page.getByRole("button", { name: "Retry" }).query()).toBeNull();
});

it("retries a failed run", async () => {
  const pressed = panel("failed", { canRetry: true });
  await page.getByRole("button", { name: "Retry" }).click();
  expect(pressed).toEqual(["retry"]);
  expect(page.getByRole("button", { name: "Run again" }).query()).toBeNull();
});

it("offers no new run while the server is away", () => {
  panel("succeeded", { canRetry: false, denyReason: "Server not reachable" });
  expect(page.getByRole("button", { name: "Run again" }).query()).toBeNull();
});
