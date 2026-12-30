import { afterEach, expect, it } from "vitest";
import { page } from "vitest/browser";
import { cleanup, render } from "../../../../../../packages/ui/src/testdata/render.tsx";
import { run, scfViewProps } from "../testdata/scf.ts";
import { ScfRunView } from "./ScfRunView.tsx";

afterEach(cleanup);

it("keeps its heading while loading", async () => {
  render(<ScfRunView {...scfViewProps} data={{ state: "loading" }} />);
  await expect.element(page.getByRole("heading", { level: 1, name: "SCF" })).toBeVisible();
});

it("shows the live monitor while running and the trace afterwards", async () => {
  render(<ScfRunView {...scfViewProps} run={{ ...run, state: "running", validity: null }} />);
  await expect.element(page.getByText("No iteration yet of at most 73", { exact: false })).toBeVisible();
  cleanup();
  render(<ScfRunView {...scfViewProps} />);
  await expect.element(page.getByText("2 iterations of at most 73", { exact: false })).toBeVisible();
  await expect.element(page.getByRole("group", { name: "SCF trace" })).toBeVisible();
});

it("says so when the run did not converge", async () => {
  render(<ScfRunView {...scfViewProps} run={{ ...run, state: "nonconverged", validity: "partial" }} />);
  await expect.element(page.getByText("Not converged", { exact: false }).first()).toBeVisible();
});
