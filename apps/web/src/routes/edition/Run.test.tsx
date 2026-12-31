import { useState } from "react";
import { afterEach, expect, it } from "vitest";
import { page, userEvent } from "vitest/browser";
import { artifactListMd, attemptSucceeded, jobResponse, projectDetail } from "../../../../../tests/web/fixtures.ts";
import { cleanupApp, renderApp, sent } from "../../app/testdata/app.tsx";
import { summaryLabel } from "../../features/results/model/summary.ts";
import { moduleWith } from "../../app/testModules.ts";
import { RunRoute } from "./Run.tsx";

afterEach(cleanupApp);

const base = `/api/v1/attempts/${attemptSucceeded.id}`;

it("shows the summary values and a module's view, and closes the stream on unmount", async () => {
  const module = moduleWith({ views: () => [{ id: "probe", label: "Probe view", content: null }] });
  // The fixture holds results only; one bookkeeping value checks the collapsed section.
  const manifest = artifactListMd.manifest!;
  const list = { ...artifactListMd, manifest: { ...manifest, summary: { ...manifest.summary, potential_blocks: { value: 36, units: "1" } } } };
  const app = await renderApp(
    <RunRoute edition={attemptSucceeded.edition} attemptId={attemptSucceeded.id} view="status" module={module}
      onView={() => {}} onNavigate={() => {}} />,
    {
      [`GET ${base}`]: [{ status: 200, json: attemptSucceeded }],
      [`GET ${base}/events`]: [{ status: 200, sse: [] }],
      [`GET ${base}/artifacts`]: [{ status: 200, json: list }],
    },
  );
  const summary = Object.keys(artifactListMd.manifest?.summary ?? {}).filter((k) => !k.endsWith("_columns"));
  expect(summary.length).toBeGreaterThan(0);
  // The key numbers beside the stage repeat some of them, so each is looked for in Analysis.
  const details = page.getByRole("region", { name: "Analysis" });
  for (const name of summary) await expect.element(details.getByRole("group", { name: summaryLabel(name), includeHidden: true, exact: true })).toBeInTheDocument();
  // Analysis is closed until asked for.
  await expect.element(page.getByText("Bookkeeping values")).not.toBeVisible();
  await page.getByRole("heading", { name: "Analysis" }).click();
  await expect.element(page.getByText("Bookkeeping values")).toBeVisible();
  for (const name of ["Measurements", "Data", "Record"]) await expect.element(page.getByRole("tab", { name })).toBeVisible();
  const hidden = details.getByRole("group", { name: "Potential energy blocks", includeHidden: true });
  await expect.element(hidden).not.toBeVisible();
  await userEvent.click(page.getByText("Bookkeeping values"));
  await expect.element(hidden).toBeVisible();
  await expect.element(page.getByRole("tab", { name: "Probe view" })).toBeVisible();
  app.unmount();
  await expect.poll(() => app.streams()).toBe(0);
});

it("shows the new name once the simulation is renamed, which sends no event", async () => {
  const project = `/api/v1/projects/${attemptSucceeded.projectId}`;
  const renamed = { ...attemptSucceeded, projectName: "Slow melt" };
  await renderApp(
    <RunRoute edition={attemptSucceeded.edition} attemptId={attemptSucceeded.id} view="status" module={undefined} onView={() => {}} onNavigate={() => {}} />,
    {
      [`GET ${base}`]: [{ status: 200, json: attemptSucceeded }, { status: 200, json: renamed }],
      [`GET ${base}/events`]: [{ status: 200, sse: [] }],
      [`GET ${base}/artifacts`]: [{ status: 200, json: artifactListMd }],
      [`GET ${project}`]: [{ status: 200, json: { ...projectDetail, id: attemptSucceeded.projectId } }],
      [`PATCH ${project}`]: [{ status: 200, json: { ...projectDetail, name: "Slow melt" } }],
    },
  );
  await page.getByRole("button", { name: `Actions for ${attemptSucceeded.projectName}` }).click();
  await page.getByText("Rename", { exact: true }).click();
  await page.getByRole("textbox", { name: "Name" }).fill("Slow melt");
  await page.getByRole("button", { name: "Save name" }).click();
  await expect.element(page.getByRole("heading", { level: 1, name: "Slow melt" })).toBeVisible();
});

it("keeps the run on screen when reading it again fails", async () => {
  const running = { ...attemptSucceeded, state: "running" as const, validity: null };
  const problem = { type: "about:blank", title: "t", status: 503, code: "unavailable", detail: "d", traceId: "tr", recoverable: true, issues: [] };
  const app = await renderApp(
    <RunRoute edition={running.edition} attemptId={running.id} view="status" module={undefined} onView={() => {}} onNavigate={() => {}} />,
    {
      [`GET ${base}`]: [{ status: 200, json: running }, { status: 503, json: problem }],
      [`GET ${base}/events`]: [{ status: 200, sse: [] }],
      [`GET ${base}/artifacts`]: [{ status: 200, json: { ...artifactListMd, manifest: null, artifacts: [] } }],
      [`POST ${base}/cancel`]: [{ status: 202, json: running }],
    },
  );
  await page.getByRole("button", { name: "Stop", exact: true }).click();
  await expect.element(page.getByRole("alert")).toBeVisible();
  expect((await sent(app, "GET", base)).length).toBeGreaterThan(1);
  await expect.element(page.getByRole("button", { name: "Stop", exact: true })).toBeVisible();
});

it("downloads an artifact too large for one request in parts, not through a link the server refuses", async () => {
  const big = { ...artifactListMd.artifacts[0]!, name: "positions.bsar", dtype: "f64" as const, shape: [2_000_000, 3], bytes: 48_000_000 };
  await renderApp(
    <RunRoute edition={attemptSucceeded.edition} attemptId={attemptSucceeded.id} view="provenance" module={undefined}
      onView={() => {}} onNavigate={() => {}} />,
    {
      [`GET ${base}`]: [{ status: 200, json: attemptSucceeded }],
      [`GET ${base}/events`]: [{ status: 200, sse: [] }],
      [`GET ${base}/artifacts`]: [{ status: 200, json: { ...artifactListMd, artifacts: [big] } }],
    },
  );
  await expect.element(page.getByRole("button", { name: "Download positions.bsar" })).toBeVisible();
  expect(page.getByRole("link", { name: "positions.bsar" }).query()).toBeNull();
});

it("follows a retry and a resume to the new attempt", async () => {
  for (const [state, label, path] of [["failed", "Retry", "retry"], ["cancelled", "Continue", "resume"]] as const) {
    const run = { ...attemptSucceeded, state, validity: null, action: "md" };
    const went: string[] = [];
    await renderApp(
      <RunRoute edition={run.edition} attemptId={run.id} view="status" module={undefined} onView={() => {}} onNavigate={(to) => went.push(to)} />,
      {
        [`GET ${base}`]: [{ status: 200, json: run }],
        [`GET ${base}/events`]: [{ status: 200, sse: [] }],
        [`GET ${base}/artifacts`]: [{ status: 200, json: { ...artifactListMd, manifest: null, artifacts: [] } }],
        [`POST ${base}/${path}`]: [{ status: 202, json: jobResponse }],
      },
    );
    await page.getByRole("button", { name: label }).click();
    await expect.poll(() => went).toEqual([`/${run.edition}/runs/${jobResponse.attempt.id}`]);
    await cleanupApp();
  }
});

it("runs a finished run again as a new job of the same recipe, watched", async () => {
  const run = { ...attemptSucceeded, action: "md", live: true };
  const went: string[] = [];
  const app = await renderApp(
    <RunRoute edition={run.edition} attemptId={run.id} view="status" module={undefined} onView={() => {}} onNavigate={(to) => went.push(to)} />,
    {
      [`GET ${base}`]: [{ status: 200, json: run }],
      [`GET ${base}/events`]: [{ status: 200, sse: [] }],
      [`GET ${base}/artifacts`]: [{ status: 200, json: artifactListMd }],
      [`POST /api/v1/projects/${run.projectId}/jobs`]: [{ status: 202, json: jobResponse }],
    },
  );
  await page.getByRole("button", { name: "Run again" }).click();
  await expect.poll(() => went).toEqual([`/${run.edition}/runs/${jobResponse.attempt.id}`]);
  const posts = (await app.requests()).filter((r) => r.method === "POST");
  expect(posts.map((r) => [r.path, r.body])).toEqual([[`/api/v1/projects/${run.projectId}/jobs`, { recipeId: run.recipeId, live: true }]]);
});

it("retries a single run as a watched one, in the one request", async () => {
  const run = { ...attemptSucceeded, state: "failed" as const, validity: null, action: "md", studyId: null };
  const went: string[] = [];
  const app = await renderApp(
    <RunRoute edition={run.edition} attemptId={run.id} view="status" module={undefined} onView={() => {}} onNavigate={(to) => went.push(to)} />,
    {
      [`GET ${base}`]: [{ status: 200, json: run }],
      [`GET ${base}/events`]: [{ status: 200, sse: [] }],
      [`GET ${base}/artifacts`]: [{ status: 200, json: { ...artifactListMd, manifest: null, artifacts: [] } }],
      [`POST ${base}/retry`]: [{ status: 202, json: jobResponse }],
    },
  );
  await page.getByRole("button", { name: "Retry" }).click();
  await expect.poll(() => went).toHaveLength(1);
  const changes = (await app.requests()).filter((r) => r.method !== "GET");
  expect(changes.map((r) => [r.method, r.path, r.body])).toEqual([["POST", `${base}/retry`, { live: true }]]);
});

it("shows the progress of a run that has no live picture", async () => {
  const running = { ...attemptSucceeded, action: "md", state: "running" as const, validity: null, progress: { step: 400, total: 1000 } };
  await renderApp(
    <RunRoute edition={running.edition} attemptId={running.id} view="status" module={undefined} onView={() => {}} onNavigate={() => {}} />,
    {
      [`GET ${base}`]: [{ status: 200, json: running }],
      [`GET ${base}/events`]: [{ status: 200, sse: [] }],
      [`GET ${base}/artifacts`]: [{ status: 200, json: { ...artifactListMd, manifest: null, artifacts: [] } }],
      [`GET ${base}/live`]: [{ status: 200, live: { files: [], everyMs: 1, control: { live: false, paused: false, stepsPerSecond: 0 } } }],
    },
  );
  await expect.element(page.getByText("Running", { exact: true })).toBeVisible();
  await expect.element(page.getByRole("group", { name: "Step" })).toHaveTextContent("Step400of 1000");
  await expect.element(page.getByRole("progressbar", { name: "Run progress" })).toHaveAttribute("aria-valuenow", "0.4");
  expect(page.getByRole("button", { name: "Pause" }).query()).toBeNull();
  expect(page.getByRole("radio", { name: "Max" }).query()).toBeNull();
});

it("shows the live frames with their numbers and sends pause, speed and cancel", async () => {
  const running = { ...attemptSucceeded, edition: "quantum" as const, action: "scf" as const, state: "running" as const, validity: null };
  const frames = [1, 2, 3, 4, 5].map((n) => `fixtures/analytic/live/h2o-631g/frame-00${n}.bin`);
  const app = await renderApp(
    <RunRoute edition="quantum" attemptId={running.id} view="status" module={undefined} onView={() => {}} onNavigate={() => {}} />,
    {
      [`GET ${base}`]: [{ status: 200, json: running }],
      [`GET ${base}/events`]: [{ status: 200, sse: [] }],
      [`GET ${base}/artifacts`]: [{ status: 200, json: { ...artifactListMd, manifest: null, artifacts: [] } }],
      [`GET ${base}/live`]: [{ status: 200, live: { files: frames, everyMs: 20, control: { live: true, paused: false, stepsPerSecond: 1.5 } } }],
      [`PUT ${base}/live-control`]: [{ status: 204 }],
      [`POST ${base}/cancel`]: [{ status: 202, json: running }],
    },
  );
  await expect.element(page.getByText("Live preview", { exact: true })).toBeVisible();
  await expect.element(page.getByRole("group", { name: "Iteration" })).toHaveTextContent("Iteration4");
  await expect.element(page.getByRole("img", { name: /^Total energy so far/ })).toBeVisible();
  await page.getByRole("button", { name: "Pause" }).click();
  await page.getByRole("radio", { name: "Max" }).click({ force: true });
  await expect.poll(async () => (await sent(app, "PUT", `${base}/live-control`)).length).toBe(2);
  const controls = (await app.requests()).filter((r) => r.method === "PUT").map((r) => r.body);
  expect(controls).toEqual([{ paused: true, stepsPerSecond: 1.5 }, { paused: true, stepsPerSecond: 0 }]);
  await page.getByRole("button", { name: "Stop", exact: true }).click();
  await expect.poll(async () => (await sent(app, "POST", `${base}/cancel`)).length).toBe(1);
});

it("says why a queued run waits and lets the other one finish, with no pause or speed of its own", async () => {
  const waitingFor = { attemptId: "00000000-0000-4000-8000-000000000009", jobId: jobResponse.jobId, projectId: attemptSucceeded.projectId,
    projectName: "Hot gas of atoms", edition: "materials" as const, action: "md", state: "running" as const, paused: true };
  const queued = { ...attemptSucceeded, state: "queued" as const, validity: null, action: "md", live: true, waitingFor };
  const other = `/api/v1/attempts/${waitingFor.attemptId}/live-control`;
  const app = await renderApp(
    <RunRoute edition={queued.edition} attemptId={queued.id} view="status" module={undefined} onView={() => {}} onNavigate={() => {}} />,
    {
      [`GET ${base}`]: [{ status: 200, json: queued }],
      [`GET ${base}/events`]: [{ status: 200, sse: [] }],
      [`GET ${base}/artifacts`]: [{ status: 200, json: { ...artifactListMd, manifest: null, artifacts: [] } }],
      [`GET ${base}/live`]: [{ status: 200, live: { files: [], everyMs: 1, control: { live: true, paused: false, stepsPerSecond: 600 } } }],
      [`PUT ${other}`]: [{ status: 204 }],
    },
  );
  await expect.element(page.getByText("Waiting for: Hot gas of atoms, paused")).toBeVisible();
  expect(page.getByRole("button", { name: "Pause" }).query()).toBeNull();
  expect(page.getByRole("radio", { name: "Max" }).query()).toBeNull();
  expect(page.getByRole("progressbar").query()).toBeNull();
  await page.getByRole("button", { name: "Let it finish at full speed" }).click();
  await expect.poll(async () => (await sent(app, "PUT", other)).length).toBe(1);
  expect((await app.requests()).find((r) => r.method === "PUT")!.body).toEqual({ paused: false, stepsPerSecond: 0 });
  // The wait is read again, so that the page moves on when the slot frees.
  await expect.poll(async () => (await sent(app, "GET", base)).length, { timeout: 10_000 }).toBeGreaterThan(1);
});

it("keeps the stage on screen while another run is read", async () => {
  const first = { ...attemptSucceeded, action: "md" };
  const next = { ...first, id: "0190a000-0000-7000-8000-00000000beef" };
  const nextBase = `/api/v1/attempts/${next.id}`;
  const none = { ...artifactListMd, manifest: null, artifacts: [] };
  function Harness() {
    const [id, setId] = useState(first.id);
    return (
      <>
        <button onClick={() => setId(next.id)}>Other run</button>
        <RunRoute edition={first.edition} attemptId={id} view="status" module={undefined} onView={() => {}} onNavigate={() => {}} />
      </>
    );
  }
  await renderApp(<Harness />, {
    [`GET ${base}`]: [{ status: 200, json: first }],
    [`GET ${base}/events`]: [{ status: 200, sse: [] }],
    [`GET ${base}/artifacts`]: [{ status: 200, json: none }],
    [`GET ${nextBase}`]: [{ status: 200, json: { ...next, projectName: "The next one" } }],
    [`GET ${nextBase}/events`]: [{ status: 200, sse: [] }],
    [`GET ${nextBase}/artifacts`]: [{ status: 200, json: none }],
  });
  await expect.element(page.getByText("This run has no picture. Its results are below.")).toBeVisible();
  const stage = document.querySelector(".ui-stage-view");
  await page.getByRole("button", { name: "Other run" }).click();
  await expect.element(page.getByRole("heading", { level: 1, name: "The next one" })).toBeVisible();
  expect(document.querySelector(".ui-stage-view")).toBe(stage);
});
