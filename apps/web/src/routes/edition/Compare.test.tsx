import { afterEach, expect, it } from "vitest";
import { page, userEvent } from "vitest/browser";
import { comparison, problemComparison } from "../../../../../tests/web/fixtures.ts";
import { cleanup, render } from "../../../../../packages/ui/src/testdata/render.tsx";
import { CompareView } from "./Compare.tsx";

afterEach(cleanup);

const candidates = [
  { id: "a", label: "Run a", validity: "accepted" as const, selected: true },
  { id: "b", label: "Run b", validity: "partial" as const, selected: true },
];
const error = {
  code: problemComparison.code, status: problemComparison.status, traceId: problemComparison.traceId,
  message: problemComparison.detail, recoverable: false, issues: problemComparison.issues,
};

it("lists the reasons, shows no result and posts the model difference choice", async () => {
  const posted: boolean[] = [];
  const rendered = render(<CompareView candidates={candidates} result={null} error={error} extra={null} onToggle={() => {}}
    onCompare={(allow) => posted.push(allow)} />);
  for (const issue of problemComparison.issues) expect(rendered.container.textContent).toContain(issue.message);
  expect(rendered.container.textContent).not.toContain("Differences");
  await userEvent.click(page.getByRole("checkbox", { name: "Allow model differences" }));
  await userEvent.click(page.getByRole("button", { name: "Compare" }));
  expect(posted).toEqual([true]);
});

it("lists the differences of a comparison", async () => {
  const rendered = render(<CompareView candidates={candidates} result={comparison} error={null} extra={null} onToggle={() => {}} onCompare={() => {}} />);
  await expect.element(page.getByRole("heading", { name: "Differences" })).toBeVisible();
  for (const d of comparison.differences) expect(rendered.container.textContent).toContain(d.path);
});
