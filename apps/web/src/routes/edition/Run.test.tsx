import { useState } from "react";
import { afterEach, expect, it } from "vitest";
import { page, userEvent } from "vitest/browser";
import { artifactListMd, attemptSucceeded, jobList, jobResponse, projectDetail } from "../../../../../tests/web/fixtures.ts";
import { cleanupApp, renderApp, sent } from "../../app/testdata/app.tsx";
import { summaryLabel } from "../../features/results/model/summary.ts";
import { moduleWith } from "../../app/testModules.ts";
import { RunRoute, RunView } from "./Run.tsx";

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
  const app = await renderApp(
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
  await page.getByRole("button", { name: "Download positions.bsar" }).click();
  // The server of this test has no data for it, so the page says so; the part was asked for by its window.
  await expect.element(page.getByRole("alert")).toBeVisible();
  expect((await sent(app, "GET", `/api/v1/artifacts/${big.id}/data`))[0]).toMatchObject({ query: { offset: "0" } });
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

it("runs a finished run again as a new job of the same recipe, watched only if the first was", async () => {
  for (const live of [true, false]) {
    const run = { ...attemptSucceeded, action: "md", live };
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
    expect(posts.map((r) => [r.path, r.body])).toEqual([
      [`/api/v1/projects/${run.projectId}/jobs`, live ? { recipeId: run.recipeId, live: true } : { recipeId: run.recipeId }],
    ]);
    await cleanupApp();
  }
});

it("keeps the last live picture of a run that ends while it is watched, and says what was seen", async () => {
  const running = { ...attemptSucceeded, edition: "quantum" as const, action: "scf" as const, state: "running" as const, validity: null, seq: 0 };
  const frames = [1, 2].map((n) => `fixtures/analytic/live/h2o-631g/frame-00${n}.bin`);
  await renderApp(
    <RunRoute edition="quantum" attemptId={running.id} view="status" module={undefined} onView={() => {}} onNavigate={() => {}} />,
    {
      [`GET ${base}`]: [{ status: 200, json: running }],
      // The first stream is refused, so the end is heard only when it is opened again, after the frames.
      [`GET ${base}/events`]: [{ status: 503 }, { status: 200, sse: [
        { seq: 1, attemptId: running.id, at: "2026-12-30T10:00:05Z", type: "terminal", state: "succeeded", validity: "accepted", code: null },
      ] }],
      [`GET ${base}/artifacts`]: [{ status: 200, json: { ...artifactListMd, manifest: null, artifacts: [] } }],
      [`GET ${base}/live`]: [{ status: 200, live: { files: frames, everyMs: 20, control: { live: true, paused: false, stepsPerSecond: 0 } } }],
    },
  );
  await expect.element(page.getByText("What you are seeing"), { timeout: 15_000 }).toBeVisible();
  await expect.element(page.getByRole("button", { name: "Run again" })).toBeVisible();
  expect(page.getByText("This run has no picture. Its results are below.").query()).toBeNull();
}, 60_000);

it("names an action it has no words for, and opens a duplicate made from the run's menu", async () => {
  const run = { ...attemptSucceeded, action: "anneal" };
  const went: string[] = [];
  await renderApp(
    <RunRoute edition={run.edition} attemptId={run.id} view="status" module={undefined} onView={() => {}} onNavigate={(to) => went.push(to)} />,
    {
      [`GET ${base}`]: [{ status: 200, json: run }],
      [`GET ${base}/events`]: [{ status: 200, sse: [] }],
      [`GET ${base}/artifacts`]: [{ status: 200, json: artifactListMd }],
      "POST /api/v1/projects": [{ status: 201, json: projectDetail }],
    },
  );
  await expect.element(page.getByRole("region", { name: `${run.projectName}: anneal` })).toBeVisible();
  await page.getByRole("button", { name: `Actions for ${run.projectName}` }).click();
  await page.getByText("Duplicate", { exact: true }).click();
  await expect.poll(() => went).toEqual([`/${run.edition}/projects/${projectDetail.id}`]);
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
      [`POST /api/v1/attempts/${waitingFor.attemptId}/cancel`]: [{ status: 202, json: attemptSucceeded }],
    },
  );
  await expect.element(page.getByText("Waiting for: Hot gas of atoms, paused")).toBeVisible();
  expect(page.getByRole("button", { name: "Pause" }).query()).toBeNull();
  expect(page.getByRole("radio", { name: "Max" }).query()).toBeNull();
  expect(page.getByRole("progressbar").query()).toBeNull();
  await page.getByRole("button", { name: "Let it finish at full speed" }).click();
  await expect.poll(async () => (await sent(app, "PUT", other)).length).toBe(1);
  expect((await app.requests()).find((r) => r.method === "PUT")!.body).toEqual({ paused: false, stepsPerSecond: 0 });
  await page.getByRole("button", { name: "Stop that run" }).click();
  await expect.poll(async () => (await sent(app, "POST", `/api/v1/attempts/${waitingFor.attemptId}/cancel`)).length).toBe(1);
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

it("draws the stored metrics, keeps events and files in the record, and exports what is ticked", async () => {
  const seen: string[] = [];
  const saved: string[] = [];
  // A download is a click on a link made for it: its file name is what the reader gets.
  const keep = (e: MouseEvent) => {
    const link = e.target as HTMLAnchorElement;
    if (link.download) { saved.push(link.download); e.preventDefault(); }
  };
  document.addEventListener("click", keep, true);
  const stream = {
    snapshot: { ...attemptSucceeded, state: "succeeded" as const }, warnings: ["energy_drift"],
    connectivity: { status: "stale" as const, lastConfirmedAt: 0 },
    series: [{ seq: 1, step: 10, values: { total: -1 } }, { seq: 2, step: 20, values: { total: -1.01 } }],
  };
  const props = {
    stream, artifacts: { ...artifactListMd, manifest: { ...artifactListMd.manifest!, seed: null } }, actionError: null,
    artifactHref: (id: string) => `/api/v1/artifacts/${id}/data`, extraViews: [], line: "Water · STO-3G",
    exportState: { status: "idle" as const, sha256: null, href: null, error: null },
    onView: (id: string) => seen.push(`view ${id}`), onCancel: () => {}, onRetry: () => {}, onResume: () => {},
    onExport: () => seen.push("export"), onReload: () => {},
    runs: [{ id: "a", label: "Run 1", onSelect: () => {} }, { id: "b", label: "Run 2", onSelect: () => {} }],
  };
  const view = await renderApp(<RunView {...props} view="data" />);
  await expect.element(page.getByText("Water · STO-3G")).toBeVisible();
  await expect.element(page.getByRole("button", { name: "Run 1 of 2" })).toBeVisible();
  await userEvent.click(page.getByRole("button", { name: /CSV/ }).first());
  await userEvent.click(page.getByRole("button", { name: /PNG/ }).first());
  await expect.poll(() => saved.length).toBe(2);
  await userEvent.click(page.getByRole("tab", { name: "Record" }));
  await userEvent.click(page.getByRole("tab", { name: "Measurements" }));
  expect(seen).toEqual(["view record", "view status"]);

  // A menu of the simulation lists the other runs only when there are any.
  view.rerender(<RunView {...props} view="data" runs={undefined} more={(others) => <p>{others.length} other runs</p>} />);
  await expect.element(page.getByText("0 other runs")).toBeVisible();

  view.rerender(<RunView {...props} view="record" />);
  await expect.element(page.getByText("none", { exact: true })).toBeVisible();

  await userEvent.click(page.getByRole("button", { name: "Export" }));
  const box = page.getByRole("checkbox");
  await userEvent.click(box);
  await expect.element(page.getByRole("button", { name: "Start export" })).toHaveAttribute("aria-disabled", "true");
  await userEvent.click(box);
  await userEvent.click(page.getByRole("button", { name: "Start export" }));
  await userEvent.click(page.getByRole("button", { name: "Close" }));
  expect(seen.at(-1)).toBe("export");
  document.removeEventListener("click", keep, true);
});

it("lists the other runs, follows what the edition's setup and study ask, and refuses another kind's address", async () => {
  const run = { ...attemptSucceeded, edition: "materials" as const, action: "md" };
  const other = { ...run, id: "0190a000-0000-7000-8000-00000000beef", createdAt: "2020-01-01T00:00:00Z" };
  const went: string[] = [];
  const module = moduleWith({
    setup: (_, p) => (
      <>
        <button onClick={() => p.onPreview({ kind: "structure", unit: "sigma", cell: null, atoms: [] })}>Preview it</button>
        <button onClick={() => p.onPreview(null)}>Stop preview</button>
        <button onClick={() => p.onRun("new")}>Run it</button>
      </>
    ),
    studySheet: (_, p) => <button onClick={() => p.onStarted("/materials/studies/s")}>Start study</button>,
    runLine: () => "256 atoms",
  });
  const routes = {
    [`GET ${base}`]: [{ status: 200, json: run }],
    [`GET ${base}/events`]: [{ status: 200, sse: [] }],
    [`GET ${base}/artifacts`]: [{ status: 200, json: { ...artifactListMd, config: {} } }],
    "GET /api/v1/jobs": [{ status: 200, json: { items: [run, other].map((attempt) => ({ ...jobList.items[0]!, attempt })), nextCursor: null } }],
    "POST /api/v1/exports": [{ status: 503, json: { type: "about:blank", title: "t", status: 503, code: "unavailable", detail: "d", traceId: "tr", recoverable: true, issues: [] } }],
  };
  const compared: string[] = [];
  const app = await renderApp(
    <RunRoute edition="materials" attemptId={run.id} view="status" module={module} onView={() => {}}
      onNavigate={(to) => went.push(to)} onCompare={() => compared.push("compare")} />, routes);
  await expect.element(page.getByText("256 atoms")).toBeVisible();
  await page.getByRole("button", { name: `Actions for ${run.projectName}` }).click();
  await page.getByText(/^Run 1 ·/).click();
  await page.getByRole("button", { name: "Run it" }).click();
  await page.getByRole("button", { name: "Start study" }).click();
  expect(went).toEqual([`/materials/runs/${other.id}`, "/materials/runs/new", "/materials/studies/s"]);
  await page.getByRole("button", { name: "Preview it" }).click();
  await expect.element(page.getByText("Preview, not calculated")).toBeVisible();
  await page.getByRole("button", { name: "Stop preview" }).click();
  await expect.poll(() => page.getByText("Preview, not calculated").query()).toBeNull();
  await page.getByRole("button", { name: /^Compare/ }).click();
  expect(compared).toEqual(["compare"]);
  await page.getByRole("button", { name: "Export" }).click();
  await page.getByRole("button", { name: "Start export" }).click();
  await expect.poll(async () => (await sent(app, "POST", "/api/v1/exports")).length).toBe(1);
  await cleanupApp();

  await renderApp(<RunRoute edition="materials" attemptId={run.id} view="status" module={undefined} onView={() => {}}
    onNavigate={(to) => went.push(to)} />, routes);
  await page.getByRole("button", { name: "Change settings" }).click();
  expect(went.at(-1)).toBe(`/materials/projects/${run.projectId}/experiments/new`);
  await cleanupApp();

  await renderApp(<RunRoute edition="quantum" attemptId={run.id} view="status" module={undefined} onView={() => {}} onNavigate={() => {}} />, routes);
  await expect.element(page.getByRole("heading", { name: /not found/i })).toBeVisible();
});

it("says why a run that cannot be read at all is not shown", async () => {
  await renderApp(<RunRoute edition="materials" attemptId={attemptSucceeded.id} view="status" module={undefined} onView={() => {}} onNavigate={() => {}} />);
  await expect.element(page.getByRole("heading", { level: 1, name: "Run" })).toBeVisible();
});

it("says that a preview is not calculated, and whom the controls are for while a run goes on", async () => {
  const running = { ...attemptSucceeded, edition: "materials" as const, action: "md", state: "running" as const, validity: null };
  const module = moduleWith({
    setup: (_, p) => <button onClick={() => p.onPreview({ kind: "structure", unit: "sigma", cell: null, atoms: [] })}>Preview it</button>,
  });
  await renderApp(
    <RunRoute edition="materials" attemptId={running.id} view="status" module={module} onView={() => {}} onNavigate={() => {}} />,
    {
      [`GET ${base}`]: [{ status: 200, json: running }],
      [`GET ${base}/events`]: [{ status: 200, sse: [] }],
      [`GET ${base}/artifacts`]: [{ status: 200, json: { ...artifactListMd, manifest: null, artifacts: [] } }],
      [`GET ${base}/live`]: [{ status: 200, live: { files: [], everyMs: 1, control: { live: true, paused: false, stepsPerSecond: 0 } } }],
    },
  );
  await page.getByRole("button", { name: "Preview it" }).click();
  await expect.element(page.getByText("These control the run that goes on.")).toBeVisible();
});
