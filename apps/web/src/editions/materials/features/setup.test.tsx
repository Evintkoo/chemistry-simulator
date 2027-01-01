import { afterEach, expect, it } from "vitest";
import { page } from "vitest/browser";
import { artifactListMd, attemptSucceeded, capabilities } from "../../../../../../tests/web/fixtures.ts";
import { cleanupApp, renderApp } from "../../../app/testdata/app.tsx";
import { composeFeatures } from "../feature.ts";
import setup from "./setup.tsx";

afterEach(cleanupApp);

const { module } = composeFeatures({ "./features/setup.tsx": { default: setup } });
const props = { onPreview: () => {}, onRun: () => {} };

it.each(["analyze", "scf", "field"])("offers no setup beside a %s run", (action) => {
  expect(module.setup!({ ...attemptSucceeded, action }, props)).toBeNull();
});

it.each(["md", "mc", "relax"])("shows the setup of a %s run, read from the run", async (action) => {
  const run = { ...attemptSucceeded, action };
  await renderApp(<>{module.setup!(run, props)}</>, {
    "GET /api/v1/capabilities": [{ status: 200, json: capabilities }],
    [`GET /api/v1/attempts/${run.id}/artifacts`]: [{ status: 422, json: { type: "about:blank", title: "t", status: 422, code: "unsupported", detail: "d", traceId: "tr", recoverable: false, issues: [] } }],
    [`GET /api/v1/projects/${run.projectId}`]: [{ status: 200, json: { ...artifactListMd, id: run.projectId } }],
  });
  await expect.element(page.getByText("The setup of this run could not be read.")).toBeVisible();
});
