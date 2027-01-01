import { afterEach, expect, it } from "vitest";
import { page } from "vitest/browser";
import { artifactListRelax } from "../../../../../../tests/web/fixtures.ts";
import { cleanupApp, renderApp, rowsRoute } from "../../../app/testdata/app.tsx";
import type { Api } from "@bstudio/web-client";
import { useApi } from "../../../app/providers.tsx";
import { RelaxView } from "./RelaxView.tsx";

afterEach(cleanupApp);

it("waits for the run to finish", async () => {
  await renderApp(<RelaxView attemptId="a" state="running" validity="unavailable" />);
  await expect.element(page.getByText("The relaxation is shown when the run has finished.")).toBeVisible();
});

it("shows the error and no number when the artifacts cannot be read", async () => {
  const problem = { type: "about:blank", title: "t", status: 500, code: "integrity", detail: "d", traceId: "tr", recoverable: false, issues: [] };
  const view = await renderApp(<RelaxView attemptId="a" state="succeeded" validity="accepted" />, {
    "GET /api/v1/attempts/a/artifacts": [{ status: 500, json: problem }],
  });
  await expect.element(page.getByRole("alert")).toBeVisible();
  expect(view.container.querySelector("table")).toBeNull();
});

const named = (name: string) => artifactListRelax.artifacts.find((a) => a.name === name)!;

it("draws a finished relaxation and saves its table and pictures", async () => {
  let api: Api | undefined;
  const Log = () => { api = useApi(); return null; };
  const app = await renderApp(<div style={{ width: 1000 }}><Log /><RelaxView attemptId="r1" state="succeeded" validity="accepted" /></div>, {
    "GET /api/v1/attempts/r1/artifacts": [{ status: 200, json: artifactListRelax }],
    ...rowsRoute(named("relax_trace.bsar"), Float64Array.from({ length: 1500 }, (_, i) => i)),
    ...rowsRoute(named("ids.bsar"), Uint32Array.from([1, 2, 3, 4])),
    ...rowsRoute(named("positions.bsar"), Float64Array.from({ length: 12 }, (_, i) => i / 10)),
  });
  const presses = (name: string) => [...app.container.querySelectorAll("button")].filter((b) => b.textContent === name);
  await expect.poll(() => presses("Download PNG").length, { timeout: 30_000 }).toBeGreaterThan(0);
  await expect.poll(() => app.container.querySelector("canvas"), { timeout: 30_000 }).not.toBeNull();
  for (const button of presses("Download CSV")) button.click();
  const pictures = () => api!.log.entries().filter((e) => e.event === "client_figure_exported" && e.code === "png").length;
  // The picture exists only once the viewport has drawn: press until it is saved.
  // The trace chart has a picture button of its own, above the one of the viewport.
  await expect.poll(() => { presses("Download PNG").at(-1)!.click(); return pictures(); }, { timeout: 30_000 }).toBeGreaterThan(0);
}, 90_000);

it("shows a relaxation that stored neither a manifest nor a geometry", async () => {
  await renderApp(<RelaxView attemptId="r2" state="succeeded" validity="accepted" />,
    { "GET /api/v1/attempts/r2/artifacts": [{ status: 200, json: { ...artifactListRelax, manifest: null, artifacts: [] } }] });
  await expect.element(page.getByText("This run stored no final geometry.")).toBeVisible();
});
