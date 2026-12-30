import { afterEach, expect, it } from "vitest";
import { page } from "vitest/browser";
import { artifactListMd, attemptSucceeded } from "../../../../../tests/web/fixtures.ts";
import { cleanupApp, renderApp } from "../../app/testdata/app.tsx";
import { moduleWith } from "../../app/testModules.ts";
import { RunRoute } from "./Run.tsx";

afterEach(cleanupApp);

const base = `/api/v1/attempts/${attemptSucceeded.id}`;

it("shows the summary values and a module's view, and closes the stream on unmount", async () => {
  const module = moduleWith({ views: () => [{ id: "probe", label: "Probe view", content: null }] });
  const app = await renderApp(
    <RunRoute edition={attemptSucceeded.edition} attemptId={attemptSucceeded.id} view="status" module={module}
      onView={() => {}} onNavigate={() => {}} />,
    {
      [`GET ${base}`]: [{ status: 200, json: attemptSucceeded }],
      [`GET ${base}/events`]: [{ status: 200, sse: [] }],
      [`GET ${base}/artifacts`]: [{ status: 200, json: artifactListMd }],
    },
  );
  const summary = Object.keys(artifactListMd.manifest?.summary ?? {}).filter((k) => !k.endsWith("_columns"));
  expect(summary.length).toBeGreaterThan(0);
  for (const name of summary) await expect.element(page.getByRole("group", { name })).toBeVisible();
  await expect.element(page.getByRole("tab", { name: "Probe view" })).toBeVisible();
  app.unmount();
  await expect.poll(() => app.streams()).toBe(0);
});
