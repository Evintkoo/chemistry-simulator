import { afterEach, expect, it } from "vitest";
import { page, userEvent } from "vitest/browser";
import { capabilities, jobList, preferences } from "../../../../../tests/web/fixtures.ts";
import { cleanupApp, renderApp, sent } from "../../app/testdata/app.tsx";
import { SettingsRoute } from "./Settings.tsx";

afterEach(cleanupApp);

it("shows the retention days and changes the theme with If-Match", async () => {
  const app = await renderApp(<SettingsRoute />, {
    "GET /api/v1/jobs": [{ status: 200, json: jobList }],
    "PATCH /api/v1/preferences": [{ status: 200, json: preferences }],
  });
  await expect.element(page.getByText(new RegExp(`can be restored for ${capabilities.retentionDays} days`))).toBeVisible();
  await userEvent.selectOptions(page.getByRole("combobox", { name: "Theme" }), "dark");
  await expect.poll(async () => (await sent(app, "PATCH", "/api/v1/preferences")).length).toBe(1);
  expect((await sent(app, "PATCH", "/api/v1/preferences"))[0]).toMatchObject({
    body: { theme: "dark" }, headers: { "if-match": String(preferences.rowVersion) },
  });
});
