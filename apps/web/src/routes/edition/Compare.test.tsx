import { afterEach, expect, it } from "vitest";
import { page, userEvent } from "vitest/browser";
import { comparison, jobList, problemComparison } from "../../../../../tests/web/fixtures.ts";
import { cleanup, render } from "../../../../../packages/ui/src/testdata/render.tsx";
import { cleanupApp, renderApp } from "../../app/testdata/app.tsx";
import { whenWords } from "../../features/projects/model/runWords.ts";
import { CompareRoute, CompareView } from "./Compare.tsx";

afterEach(cleanup);
afterEach(cleanupApp);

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

it("names each compared run in words, not by its id", async () => {
  const named = comparison.series.map((s, i) => ({ id: s.attemptId, label: `Argon run ${i + 1}`, validity: "accepted" as const, selected: true }));
  render(<CompareView candidates={named} result={comparison} error={null} extra={null} onToggle={() => {}} onCompare={() => {}} />);
  await expect.element(page.getByRole("heading", { level: 2, name: "Argon run 1" })).toBeVisible();
  for (const s of comparison.series) expect(page.getByRole("heading", { name: `Run ${s.attemptId}` }).query()).toBeNull();
});

const paged = () => {
  const old = jobList.items[0]!;
  const job = (id: string, createdAt: string) => ({ ...old, jobId: id, attempt: { ...old.attempt, id, createdAt } });
  return { "GET /api/v1/jobs": [
    { status: 200, json: { items: [job(NEW, "2026-12-30T11:00:00Z")], nextCursor: "c1" } },
    { status: 200, json: { items: [job(OLD, "2026-01-01T00:00:00Z")], nextCursor: null } },
  ] };
};
const NEW = "00000000-0000-4000-8000-00000000000a";
const OLD = "00000000-0000-4000-8000-00000000000b";

it("reaches runs older than the first page", async () => {
  const app = await renderApp(<CompareRoute edition="materials" runs={[]} module={undefined} onRuns={() => {}} />, paged());
  await expect.element(page.getByRole("checkbox", { name: new RegExp(whenWords("2026-12-30T11:00:00Z")) })).toBeVisible();
  await page.getByRole("button", { name: "Show older runs" }).click();
  await expect.element(page.getByRole("checkbox", { name: new RegExp(whenWords("2026-01-01T00:00:00Z")) })).toBeVisible();
  const asked = (await app.requests()).filter((r) => r.path === "/api/v1/jobs");
  expect(asked.at(-1)!.query.cursor).toBe("c1");
});

it("reads on until every run of the URL is listed and ticked", async () => {
  await renderApp(<CompareRoute edition="materials" runs={[OLD]} module={undefined} onRuns={() => {}} />, paged());
  await expect.element(page.getByRole("checkbox", { name: new RegExp(whenWords("2026-01-01T00:00:00Z")) })).toBeChecked();
});
