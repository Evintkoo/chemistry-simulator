import { afterEach, expect, it } from "vitest";
import { page } from "vitest/browser";
import { cleanup, render } from "../../../../../../packages/ui/src/testdata/render.tsx";
import { scfData } from "../testdata/scf.ts";
import { SCFMonitor } from "./SCFMonitor.tsx";

afterEach(cleanup);

it("counts iterations against the limit without a percentage", async () => {
  const { container } = render(<SCFMonitor state="running" running maxIterations={73} rows={[...scfData.trace, { gap: true }]} />);
  await expect.element(page.getByText("Iteration 2 of at most 73", { exact: false })).toBeVisible();
  await expect.element(page.getByRole("progressbar", { name: "SCF running" })).toBeInTheDocument();
  await expect.element(page.getByText("Updates were missed")).toBeVisible();
  await expect.element(page.getByRole("img", { name: "not available" })).toBeInTheDocument();
  expect(container.textContent).not.toContain("%");
});
