import { afterEach, expect, it } from "vitest";
import { page } from "vitest/browser";
import { cleanup, render } from "../../../../../../packages/ui/src/testdata/render.tsx";
import { attemptSucceeded } from "../../../../../../tests/web/fixtures.ts";
import EnergyRun from "./EnergyRun.tsx";

afterEach(cleanup);

it("has its heading", async () => {
  render(<EnergyRun run={attemptSucceeded} live={{ series: [], warnings: [], connectivity: { status: "live", lastConfirmedAt: null } }} />);
  await expect.element(page.getByRole("heading", { level: 1, name: "Energy" })).toBeVisible();
});
