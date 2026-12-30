import { afterEach, expect, it } from "vitest";
import { page, userEvent } from "vitest/browser";
import { cleanup, render } from "../../../../packages/ui/src/testdata/render.tsx";
import { ActionError } from "./ActionError.tsx";

afterEach(cleanup);
const error = (code: "conflict" | "unsupported") => ({ code, status: 409, traceId: "tr", message: "m", recoverable: false, issues: [] });

it("shows nothing without an error and offers a reload on a conflict", async () => {
  const reloads: number[] = [];
  const view = render(<ActionError error={null} onReload={() => reloads.push(1)} />);
  expect(view.container.textContent).toBe("");
  view.rerender(<ActionError error={error("conflict")} onReload={() => reloads.push(1)} />);
  await expect.element(page.getByText("Changed elsewhere. Reload to see the current version.")).toBeVisible();
  await userEvent.click(page.getByRole("button", { name: "Retry" }));
  expect(reloads).toEqual([1]);
  view.rerender(<ActionError error={error("unsupported")} onReload={() => {}} />);
  await expect.element(page.getByText("The action failed")).toBeVisible();
});
