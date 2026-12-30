import { afterEach, expect, it } from "vitest";
import { page, userEvent } from "vitest/browser";
import type { RunQueueProps } from "@bstudio/contracts";
import { projectDetail } from "../../../../../tests/web/fixtures.ts";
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
  for (const part of ["Molecular dynamics", "Succeeded", "Mean temperature", "0.62252", "ε/kB"]) {
    expect(view.container.textContent).toContain(part);
  }
  expect([...view.container.querySelectorAll("button")].map((b) => b.textContent)).toEqual(["Open", "Retry"]);
  await userEvent.click(page.getByRole("button", { name: "Open" }));
  await userEvent.click(page.getByRole("button", { name: "Retry" }));
  expect(calls).toEqual(["open a1", "retry a1"]);
});

it("a project without runs says what to do", async () => {
  render(
    <ProjectView project={projectDetail} jobs={{ items: [], nextCursor: null }} hasEditionPages retentionDays={30} actionError={null}
      onReload={none} onOpen={none} onRename={none} onDuplicate={none} onArchive={none} onDelete={none} onRestore={none}
      onOpenRun={none} onCancelRun={none} onRetryRun={none} onResumeRun={none} />,
  );
  await expect.element(page.getByText("No runs yet")).toBeVisible();
  await expect.element(page.getByText("Choose New experiment to run this structure.")).toBeVisible();
});
