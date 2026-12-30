import { afterEach, expect, test } from "vitest";
import { userEvent } from "vitest/browser";
import { cleanup, renderThemed } from "../testdata/render.tsx";
import { Tooltip } from "./Tooltip.tsx";

afterEach(cleanup);

test("keyboard focus shows the content and Escape hides it", async () => {
  renderThemed(<Tooltip content="Reset view"><button type="button">R</button></Tooltip>);
  await userEvent.tab();
  await expect.poll(() => document.querySelector('[role="tooltip"]')?.textContent).toBe("Reset view");
  await userEvent.keyboard("{Escape}");
  await expect.poll(() => document.querySelector('[role="tooltip"]')).toBeNull();
});
