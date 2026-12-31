import { useState } from "react";
import { afterEach, expect, it } from "vitest";
import { page } from "vitest/browser";
import { artifactListMd, comparison, jobList, problemComparison } from "../../../../../tests/web/fixtures.ts";
import { cleanupApp, renderApp, sent } from "../../app/testdata/app.tsx";
import { CompareRoute } from "./Compare.tsx";

afterEach(cleanupApp);

const ids = comparison.series.map((s) => s.attemptId);
const jobs = () => {
  const old = jobList.items[0]!;
  const job = (id: string, name: string) => ({ ...old, jobId: id, attempt: { ...old.attempt, id, projectName: name, state: "succeeded" } });
  const files = (atoms: number) => [{ status: 200, json: { ...artifactListMd, config: { action: "md", initial_temperature: 1.4, structure: { atoms: { ids: Array(atoms).fill(1) } } } } }];
  return {
    "GET /api/v1/jobs": [{ status: 200, json: { items: [job(ids[0]!, "Cold box"), job(ids[1]!, "Hot box")], nextCursor: null } }],
    [`GET /api/v1/attempts/${ids[0]}/artifacts`]: files(256),
    [`GET /api/v1/attempts/${ids[1]}/artifacts`]: files(500),
  };
};

function Page({ start }: { readonly start: string[] }) {
  const [runs, setRuns] = useState(start);
  return <CompareRoute edition="materials" runs={runs} module={undefined} onRuns={setRuns} />;
}

it("compares as soon as the second run is added, from a result's sheet, with no id on screen", async () => {
  await renderApp(<Page start={[ids[0]!]} />, { ...jobs(), "POST /api/v1/comparisons": [{ status: 200, json: comparison }] });
  await expect.element(page.getByRole("group", { name: "Hot box" }).getByText("500 atoms", { exact: false })).toBeVisible();
  await page.getByRole("group", { name: "Hot box" }).getByRole("checkbox").click();
  await page.getByRole("button", { name: "Done" }).click();
  await expect.element(page.getByRole("columnheader", { name: "B · atoms 500 · time step 0.004" }).first()).toBeVisible();
  await expect.element(page.getByRole("rowheader", { name: "Time step" })).toBeVisible();
  await expect.element(page.getByText("A · atoms 256 · time step 0.002 · Cold box")).toBeVisible();
  for (const id of ids) expect(document.body.textContent).not.toContain(id);
  expect(document.body.textContent).not.toContain("Preparing the export");
});

it("asks before comparing runs of different models", async () => {
  const app = await renderApp(<Page start={ids} />, {
    ...jobs(),
    "POST /api/v1/comparisons": [{ status: 422, json: problemComparison }, { status: 200, json: comparison }],
  });
  await page.getByRole("button", { name: "Compare anyway" }).click();
  await expect.element(page.getByRole("table", { name: "Results" })).toBeVisible();
  const posted = (await sent(app, "POST", "/api/v1/comparisons")) as unknown as { body: { allowModelDifference: boolean } }[];
  expect(posted.map((r) => r.body.allowModelDifference)).toEqual([false, true]);
});

it("does not call two runs identical while their setups cannot be read", async () => {
  await renderApp(<Page start={ids} />, {
    "GET /api/v1/jobs": jobs()["GET /api/v1/jobs"],
    [`GET /api/v1/attempts/${ids[0]}/artifacts`]: [{ status: 503, json: problemComparison }],
    [`GET /api/v1/attempts/${ids[1]}/artifacts`]: [{ status: 503, json: problemComparison }],
    "POST /api/v1/comparisons": [{ status: 200, json: { ...comparison, differences: [] } }],
  });
  await expect.element(page.getByText("Some setups could not be read", { exact: false })).toBeVisible();
  expect(document.body.textContent).not.toContain("identical");
});
