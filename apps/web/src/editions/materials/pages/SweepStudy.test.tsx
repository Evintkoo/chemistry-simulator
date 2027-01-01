import { afterEach, expect, it } from "vitest";
import { page } from "vitest/browser";
import { artifactListMd, study } from "../../../../../../tests/web/fixtures.ts";
import { cleanupApp, renderApp } from "../../../app/testdata/app.tsx";
import { SweepStudy } from "./SweepStudy.tsx";

afterEach(cleanupApp);

const routes = Object.fromEntries(study.points.map((p) => [
  `GET /api/v1/attempts/${p.attempt.id}/artifacts`, [{ status: 200, json: artifactListMd }],
]));

it("shows the statistic note and the matrix", async () => {
  await renderApp(<SweepStudy study={study} />, routes);
  await expect.element(page.getByText("not an engine artifact", { exact: false })).toBeVisible();
  await expect.element(page.getByRole("table", { name: "Sweep matrix" })).toBeVisible();
});

it("shows the error and no matrix when the results cannot be read", async () => {
  const problem = { type: "about:blank", title: "t", status: 503, code: "unavailable", detail: "d", traceId: "tr", recoverable: true, issues: [] };
  await renderApp(<SweepStudy study={study} />,
    Object.fromEntries(Object.keys(routes).map((key) => [key, [{ status: 503, json: problem }]])));
  await expect.element(page.getByRole("alert").first()).toBeVisible();
  expect(document.querySelector("[aria-label='Sweep matrix']")).toBeNull();
});

it("reads nothing while no point is accepted", async () => {
  const none = { ...study, points: study.points.map((p) => ({ ...p, attempt: { ...p.attempt, state: "failed" as const, validity: null } })) };
  await renderApp(<SweepStudy study={none} />, {});
  await expect.element(page.getByRole("table", { name: "Sweep matrix" })).toBeVisible();
});
