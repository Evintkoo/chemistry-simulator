import { afterEach, expect, it } from "vitest";
import { page } from "vitest/browser";
import { cleanupApp, renderApp } from "../../../app/testdata/app.tsx";
import { RelaxView } from "./RelaxView.tsx";

afterEach(cleanupApp);

it("waits for the run to finish", async () => {
  await renderApp(<RelaxView attemptId="a" state="running" validity="unavailable" />);
  await expect.element(page.getByText("The relaxation is shown when the run has finished.")).toBeVisible();
});

it("shows the error and no number when the artifacts cannot be read", async () => {
  const problem = { type: "about:blank", title: "t", status: 500, code: "integrity", detail: "d", traceId: "tr", recoverable: false, issues: [] };
  const view = await renderApp(<RelaxView attemptId="a" state="succeeded" validity="accepted" />, {
    "GET /api/v1/attempts/a/artifacts": [{ status: 500, json: problem }],
  });
  await expect.element(page.getByRole("alert")).toBeVisible();
  expect(view.container.querySelector("table")).toBeNull();
});
