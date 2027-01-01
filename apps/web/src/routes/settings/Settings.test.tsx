import { afterEach, expect, it } from "vitest";
import { page, userEvent } from "vitest/browser";
import { capabilities, diagnostics, jobList, preferences } from "../../../../../tests/web/fixtures.ts";
import { cleanupApp, renderApp, sent } from "../../app/testdata/app.tsx";
import { SettingsRoute } from "./Settings.tsx";

afterEach(cleanupApp);

it("shows the retention days and changes the theme with If-Match", async () => {
  const app = await renderApp(<SettingsRoute />, {
    "GET /api/v1/jobs": [{ status: 200, json: jobList }],
    "PATCH /api/v1/preferences": [{ status: 200, json: preferences }],
  });
  await expect.element(page.getByText(new RegExp(`removed after ${capabilities.retentionDays} days`))).toBeVisible();
  await userEvent.selectOptions(page.getByRole("combobox", { name: "Theme" }), "dark");
  await expect.poll(async () => (await sent(app, "PATCH", "/api/v1/preferences")).length).toBe(1);
  expect((await sent(app, "PATCH", "/api/v1/preferences"))[0]).toMatchObject({
    body: { theme: "dark" }, headers: { "if-match": String(preferences.rowVersion) },
  });
});

it("changes the number format, and downloads the log and the chosen runs' diagnostics", async () => {
  const names: string[] = [];
  const note = (e: Event) => {
    const a = e.target as HTMLAnchorElement;
    if (!a.download) return;
    names.push(a.download);
    e.preventDefault();
  };
  document.addEventListener("click", note, true);
  const chosen = jobList.items[0]!.attempt;
  try {
    const app = await renderApp(<SettingsRoute />, {
      "GET /api/v1/jobs": [{ status: 200, json: jobList }],
      "PATCH /api/v1/preferences": [{ status: 200, json: preferences }],
      "POST /api/v1/diagnostics/export": [{ status: 200, json: diagnostics }],
    });
    await userEvent.selectOptions(page.getByRole("combobox", { name: "Number format" }), "scientific");
    await expect.poll(async () => (await sent(app, "PATCH", "/api/v1/preferences")).length).toBe(1);
    await userEvent.click(page.getByRole("button", { name: "Download log" }));
    await userEvent.click(page.getByText("Choose runs to include…"));
    const box = page.getByRole("checkbox").first();
    await userEvent.click(box);
    await userEvent.click(box);
    await userEvent.click(box);
    await userEvent.click(page.getByRole("button", { name: "Download diagnostics" }));
    await expect.poll(() => names).toEqual(["client-log.json", "diagnostics.json"]);
    expect((await sent(app, "POST", "/api/v1/diagnostics/export"))[0]).toMatchObject({ body: { attemptIds: [chosen.id] } });
  } finally {
    document.removeEventListener("click", note, true);
  }
});

it("offers older runs while there are more", async () => {
  const app = await renderApp(<SettingsRoute />, {
    "GET /api/v1/jobs?cursor=": [{ status: 200, json: { ...jobList, nextCursor: "c2" } }],
    "GET /api/v1/jobs?cursor=c2": [{ status: 200, json: { items: [], nextCursor: null } }],
  });
  await userEvent.click(page.getByText("Choose runs to include…"));
  await userEvent.click(page.getByRole("button", { name: "Show older runs" }));
  await expect.poll(async () => (await sent(app, "GET", "/api/v1/jobs")).length).toBeGreaterThan(1);
});
