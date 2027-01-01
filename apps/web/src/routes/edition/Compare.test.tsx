import { useState } from "react";
import { afterEach, expect, it } from "vitest";
import { page } from "vitest/browser";
import { artifactListMd, comparison, exportResponse, jobList, problemComparison } from "../../../../../tests/web/fixtures.ts";
import { cleanupApp, renderApp, sent } from "../../app/testdata/app.tsx";
import { CompareRoute } from "./Compare.tsx";

afterEach(cleanupApp);

const ids = comparison.series.map((s) => s.attemptId);
const jobs = () => {
  const old = jobList.items[0]!;
  const job = (id: string, name: string) => ({ ...old, jobId: id, attempt: { ...old.attempt, id, projectName: name, state: "succeeded", validity: "accepted" } });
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

const oneBad = (state: string, validity: string | null) => {
  const routes = jobs();
  const [first, second] = routes["GET /api/v1/jobs"][0]!.json.items;
  return { ...routes, "GET /api/v1/jobs": [{ status: 200, json: { items: [first, { ...second!, attempt: { ...second!.attempt, state, validity } }], nextCursor: null } }] };
};

it.each([
  ["running", null, "Hot box cannot be compared: its run has not finished."],
  ["succeeded", "partial", "Hot box cannot be compared: its run did not pass every check."],
])("says why a chosen run that is %s cannot be compared and asks for nothing that would be refused", async (state, validity, words) => {
  const app = await renderApp(<Page start={ids} />, oneBad(state, validity));
  await expect.element(page.getByText(words)).toBeVisible();
  expect(page.getByRole("button", { name: "Compare anyway" }).query()).toBeNull();
  expect(await sent(app, "POST", "/api/v1/comparisons")).toEqual([]);
  await page.getByRole("button", { name: "Remove B · Hot box" }).click();
  await expect.element(page.getByText("Choose two or more runs to see what differs.")).toBeVisible();
});

it("offers only runs that passed every check, and any other refusal is shown as it is", async () => {
  await renderApp(<Page start={[ids[0]!]} />, oneBad("succeeded", "partial"));
  await expect.element(page.getByRole("group", { name: "Cold box" })).toBeVisible();
  expect(page.getByRole("group", { name: "Hot box" }).query()).toBeNull();
  await cleanupApp();
  const refusal = { ...problemComparison, issues: [{ path: "/units", code: "not_comparable", message: "the runs use different units" }] };
  await renderApp(<Page start={ids} />, { ...jobs(), "POST /api/v1/comparisons": [{ status: 422, json: refusal }] });
  await expect.element(page.getByText("the runs use different units")).toBeVisible();
  expect(page.getByRole("button", { name: "Compare anyway" }).query()).toBeNull();
});

it("exports what is compared and says while it is prepared, when it is ready and when it failed", async () => {
  const made = (state: string) => ({ ...exportResponse, state });
  for (const [state, words] of [["running", "Preparing the export"], ["failed", "The export failed. Try again."], ["succeeded", "Download the export"]] as const) {
    await renderApp(<Page start={ids} />, {
      ...jobs(), "POST /api/v1/comparisons": [{ status: 200, json: comparison }],
      "POST /api/v1/exports": [{ status: 202, json: made(state) }],
      [`GET /api/v1/exports/${exportResponse.id}`]: [{ status: 200, json: made(state) }],
    });
    await page.getByRole("button", { name: "Export comparison" }).click();
    await expect.element(page.getByText(words)).toBeVisible();
    await cleanupApp();
  }
  await renderApp(<Page start={ids} />, {
    "GET /api/v1/jobs": [{ status: 503, json: problemComparison }],
    "POST /api/v1/exports": [{ status: 503, json: problemComparison }],
    [`GET /api/v1/attempts/${ids[0]}/artifacts`]: [{ status: 200, json: artifactListMd }],
    [`GET /api/v1/attempts/${ids[1]}/artifacts`]: [{ status: 200, json: artifactListMd }],
  });
  await expect.element(page.getByRole("alert").first()).toBeVisible();
});

it("reads older pages until a run named by the link is listed", async () => {
  const [first, second] = jobs()["GET /api/v1/jobs"][0]!.json.items;
  const app = await renderApp(<Page start={ids} />, {
    ...jobs(), "POST /api/v1/comparisons": [{ status: 200, json: comparison }],
    "GET /api/v1/jobs?cursor=": [{ status: 200, json: { items: [first], nextCursor: "c2" } }],
    "GET /api/v1/jobs?cursor=c2": [{ status: 200, json: { items: [second], nextCursor: null } }],
  });
  await expect.element(page.getByRole("table", { name: "Results" })).toBeVisible();
  expect((await sent(app, "GET", "/api/v1/jobs")).length).toBeGreaterThanOrEqual(2);
});

it("says why an export was refused", async () => {
  await renderApp(<Page start={ids} />, {
    ...jobs(), "POST /api/v1/comparisons": [{ status: 200, json: comparison }], "POST /api/v1/exports": [{ status: 503, json: problemComparison }],
  });
  await page.getByRole("button", { name: "Export comparison" }).click();
  await expect.element(page.getByRole("alert")).toBeVisible();
});
