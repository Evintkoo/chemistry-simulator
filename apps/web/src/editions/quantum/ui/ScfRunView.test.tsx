import { afterEach, expect, it } from "vitest";
import { page } from "vitest/browser";
import { cleanup, render } from "../../../../../../packages/ui/src/testdata/render.tsx";
import { run, scfViewProps } from "../testdata/scf.ts";
import { ScfRunView } from "./ScfRunView.tsx";

afterEach(cleanup);

it("keeps its heading while loading", async () => {
  render(<ScfRunView {...scfViewProps} data={{ state: "loading" }} />);
  await expect.element(page.getByRole("heading", { level: 2, name: "SCF" })).toBeVisible();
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

const saved: string[] = [];
const keep = (e: MouseEvent) => {
  const link = e.target as HTMLAnchorElement;
  if (link.download) { saved.push(link.download); e.preventDefault(); }
};

it("saves the trace and the residual figure under the attempt's id", async () => {
  document.addEventListener("click", keep, true);
  saved.length = 0;
  const data = scfViewProps.data as { state: "ready"; value: { trace: { residual: number }[] } };
  const trace = data.value.trace.map((r, i) => (i === 0 ? { ...r, residual: 0 } : r));
  render(<ScfRunView {...scfViewProps} data={{ ...data, value: { ...data.value, trace } } as never} />);
  await expect.element(page.getByText("1 residuals are not positive and are not drawn.")).toBeVisible();
  for (const button of page.getByRole("button", { name: /CSV|PNG/ }).elements()) (button as HTMLElement).click();
  await expect.poll(() => saved.length).toBeGreaterThanOrEqual(3);
  expect(saved.every((name) => name.startsWith(run.id))).toBe(true);
  document.removeEventListener("click", keep, true);
});

it("shows a failed read, a run without a trace and one that names no limit on iterations", async () => {
  const error = { code: "integrity" as const, status: 500, traceId: "tr", message: "m", recoverable: false, issues: [] };
  const view = render(<ScfRunView {...scfViewProps} data={{ state: "error", error }} />);
  await expect.element(page.getByText("integrity")).toBeVisible();
  const data = scfViewProps.data as { state: "ready"; value: { list: object } };
  view.rerender(<ScfRunView {...scfViewProps} data={{ ...data, value: { ...data.value, trace: [], list: { config: {}, manifest: null, artifacts: [] } } } as never} />);
  await expect.element(page.getByText("No SCF trace was stored for this run.")).toBeVisible();
  view.rerender(<ScfRunView {...scfViewProps} run={{ ...run, state: "running" }} data={{ state: "loading" }} />);
  await expect.element(page.getByText(/No iteration yet/)).toBeVisible();
});
