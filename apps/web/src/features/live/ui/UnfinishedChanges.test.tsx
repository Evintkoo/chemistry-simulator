import { afterEach, expect, it } from "vitest";
import { page } from "vitest/browser";
import { projectDraft } from "../../../../../../tests/web/fixtures.ts";
import { cleanupApp, renderApp } from "../../../app/testdata/app.tsx";
import { UnfinishedChanges } from "./UnfinishedChanges.tsx";

afterEach(cleanupApp);

it("hands over the saved settings when asked", async () => {
  const used: unknown[] = [];
  const draft = { ...projectDraft, recipe: { baseRevisionId: null, value: { temperature: "2" } } };
  await renderApp(<UnfinishedChanges projectId="p" settings={{ temperature: "1.4" }} onUse={(s) => used.push(s)} />,
    { "GET /api/v1/projects/p/draft": [{ status: 200, json: draft }] });
  await page.getByRole("button", { name: "Use my unfinished changes" }).click();
  expect(used).toEqual([{ temperature: "2" }]);
});
