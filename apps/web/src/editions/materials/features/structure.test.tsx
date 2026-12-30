import { afterEach, expect, it } from "vitest";
import { page } from "vitest/browser";
import { projectDetail, projectDraft } from "../../../../../../tests/web/fixtures.ts";
import { cleanupApp, renderApp } from "../../../app/testdata/app.tsx";
import { composeFeatures } from "../feature.ts";
import structure from "./structure.tsx";

afterEach(cleanupApp);

it("registers the structure page", async () => {
  const { module, missing } = composeFeatures({ "./features/structure.tsx": { default: structure } });
  expect(missing).not.toContain("structure");
  const Page = module.pages.structure;
  await renderApp(<Page projectId="p" />, {
    "GET /api/v1/projects/p": [{ status: 200, json: { ...projectDetail, structures: [] } }],
    "GET /api/v1/projects/p/draft": [{ status: 200, json: { ...projectDraft, structure: null } }],
  });
  await expect.element(page.getByRole("button", { name: "Commit revision" })).toBeVisible();
});
