import { afterEach, expect, it } from "vitest";
import { page, userEvent } from "vitest/browser";
import { cleanup, render } from "../../../../packages/ui/src/testdata/render.tsx";
import { UpdateBanner } from "./UpdateBanner.tsx";

afterEach(cleanup);

it("asks to refresh and never does it itself", async () => {
  const calls: number[] = [];
  const view = render(<UpdateBanner outdated={false} onRefresh={() => calls.push(1)} />);
  expect(view.container.textContent).toBe("");
  view.rerender(<UpdateBanner outdated onRefresh={() => calls.push(1)} />);
  expect(view.container.querySelector("[role=status]")?.textContent).toContain("A new version is available");
  expect(calls).toHaveLength(0);
  await userEvent.click(page.getByRole("button", { name: "Refresh" }));
  expect(calls).toHaveLength(1);
});
