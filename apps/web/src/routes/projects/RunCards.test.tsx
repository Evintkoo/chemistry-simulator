import { afterEach, expect, it } from "vitest";
import { page, userEvent } from "vitest/browser";
import type { RunQueueProps } from "@bstudio/contracts";
import { projectDetail, jobList } from "../../../../../tests/web/fixtures.ts";
import { cleanup, render } from "../../../../../packages/ui/src/testdata/render.tsx";
import { ProjectView } from "./Project.tsx";
import { RunCards } from "./RunCards.tsx";

afterEach(cleanup);

const row: RunQueueProps["rows"][number] = {
  attemptId: "a1", projectName: "P", edition: "materials", action: "md", state: "succeeded", progress: null,
  createdAt: "2026-12-30T00:00:00Z", canCancel: false, canRetry: true, canResume: false,
};
const none = () => {};

it("shows the action, state and results, and only the allowed actions", async () => {
  const calls: string[] = [];
  const view = render(
    <RunCards rows={[row]} results={new Map([["a1", [{ label: "Mean temperature", value: 0.62252, unit: "ε/kB" }]]])}
      onOpen={(id) => calls.push(`open ${id}`)} onCancel={none} onRetry={(id) => calls.push(`retry ${id}`)} onResume={none} />,
  );
  for (const part of ["Molecular dynamics", "Finished", "Mean temperature", "0.62252", "ε/kB"]) {
    expect(view.container.textContent).toContain(part);
  }
  expect([...view.container.querySelectorAll("button")].map((b) => b.textContent)).toEqual(["Open", "Run again"]);
  await userEvent.click(page.getByRole("button", { name: "Open" }));
  await userEvent.click(page.getByRole("button", { name: "Run again" }));
  expect(calls).toEqual(["open a1", "retry a1"]);
});

it("a project without runs says what to do", async () => {
  render(
    <ProjectView project={projectDetail} jobs={{ items: [], nextCursor: null }} hasEditionPages retentionDays={30} actionError={null}
      onReload={none} onRename={none} onDuplicate={none} onArchive={none} onDelete={none}
      onOpenRun={none} onCancelRun={none} onRetryRun={none} onResumeRun={none} />,
  );
  await expect.element(page.getByText("Not run yet")).toBeVisible();
  await expect.element(page.getByText("Choose Set up a run to calculate it.")).toBeVisible();
});

it("a project shows its runs before any of their numbers are read", async () => {
  const view = render(
    <ProjectView project={projectDetail} jobs={jobList} hasEditionPages retentionDays={30} actionError={null}
      onReload={none} onRename={none} onDuplicate={none} onArchive={none} onDelete={none}
      onOpenRun={none} onCancelRun={none} onRetryRun={none} onResumeRun={none} />,
  );
  await expect.element(page.getByRole("button", { name: "Open" }).first()).toBeVisible();
  expect(view.container.querySelector(".ui-stats")).toBeNull();
});
