import { afterEach, expect, it } from "vitest";
import { page } from "vitest/browser";
import { study } from "../../../../../../tests/web/fixtures.ts";
import { cleanupApp, renderApp } from "../../../app/testdata/app.tsx";
import { Study, type StudyKinds } from "./Study.tsx";

afterEach(cleanupApp);

const path = `GET /api/v1/studies/${study.id}`;

it("renders the component registered for the study kind", async () => {
  const kinds: StudyKinds = { sweep: ({ study: s }) => <p>{s.points.length} points</p> };
  await renderApp(<Study studyId={study.id} kinds={kinds} />, { [path]: [{ status: 200, json: study }] });
  await expect.element(page.getByText(`${study.points.length} points`)).toBeVisible();
});

it("says so when no component is registered", async () => {
  await renderApp(<Study studyId={study.id} kinds={{}} />, { [path]: [{ status: 200, json: study }] });
  await expect.element(page.getByText("This kind of study has no view here.")).toBeVisible();
});

it("shows the error of a failed read", async () => {
  const problem = { type: "about:blank", title: "t", status: 503, code: "unavailable", detail: "d", traceId: "tr", recoverable: true, issues: [] };
  await renderApp(<Study studyId={study.id} kinds={{}} />, { [path]: [{ status: 503, json: problem }] });
  await expect.element(page.getByRole("alert")).toBeVisible();
});

it("reads a failed study again, and stops asking once every point has ended", async () => {
  const problem = { type: "about:blank", title: "t", status: 422, code: "unsupported", detail: "d", traceId: "tr", recoverable: false, issues: [] };
  const ended = { ...study, points: study.points.map((p) => ({ ...p, attempt: { ...p.attempt, state: "succeeded" as const } })) };
  await renderApp(<Study studyId={study.id} kinds={{}} />, { [path]: [{ status: 422, json: problem }, { status: 200, json: ended }] });
  await page.getByRole("button", { name: "Retry" }).click();
  await expect.element(page.getByText("This kind of study has no view here.")).toBeVisible();
});
