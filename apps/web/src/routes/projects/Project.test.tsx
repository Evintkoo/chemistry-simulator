import { afterEach, expect, it } from "vitest";
import { page, userEvent } from "vitest/browser";
import { jobList, projectDetail } from "../../../../../tests/web/fixtures.ts";
import { cleanupApp, renderApp, sent } from "../../app/testdata/app.tsx";
import { ProjectRoute } from "./Project.tsx";

afterEach(cleanupApp);

const path = `/api/v1/projects/${projectDetail.id}`;

it("shows the project and duplicates it from the header", async () => {
  const app = await renderApp(<ProjectRoute projectId={projectDetail.id} hasEditionPages onNavigate={() => {}} />, {
    [`GET ${path}`]: [{ status: 200, json: projectDetail }],
    "GET /api/v1/jobs": [{ status: 200, json: jobList }],
    "POST /api/v1/projects": [{ status: 201, json: projectDetail }],
  });
  await expect.element(page.getByRole("heading", { level: 1, name: projectDetail.name })).toBeVisible();
  await userEvent.click(page.getByRole("button", { name: "Duplicate" }));
  await expect.poll(async () => (await sent(app, "POST", "/api/v1/projects")).length).toBe(1);
  expect((await sent(app, "POST", "/api/v1/projects"))[0]).toMatchObject({
    body: { name: `${projectDetail.name} copy`, edition: projectDetail.edition, duplicateOf: projectDetail.id },
  });
});
