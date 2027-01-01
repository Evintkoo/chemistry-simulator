import { afterEach, expect, it } from "vitest";
import { page, userEvent } from "vitest/browser";
import { attemptCancelled, capabilities, jobResponse } from "../../../../../tests/web/fixtures.ts";
import { cleanupApp, renderApp, sent } from "../../app/testdata/app.tsx";
import { JobsRoute } from "./Jobs.tsx";

afterEach(cleanupApp);

const attempt = { ...attemptCancelled, edition: "materials" as const, action: "md" };
const list = { items: [{ jobId: attempt.jobId, attempt }], nextCursor: null };
const path = `/api/v1/attempts/${attempt.id}/resume`;
const problem = (status: number, code: string) =>
  ({ type: "about:blank", title: "t", status, code, detail: "d", traceId: "tr", recoverable: status === 503, issues: [] });

it("repeats a refused resume with the same key", async () => {
  const app = await renderApp(<JobsRoute search={{}} onSearch={() => {}} onNavigate={() => {}} />, {
    "GET /api/v1/jobs": [{ status: 200, json: list }],
    [`POST ${path}`]: [{ status: 503, json: problem(503, "unavailable") }, { status: 202, json: jobResponse }],
  });
  await userEvent.click(page.getByRole("button", { name: "Continue" }));
  await expect.element(page.getByText("unavailable")).toBeVisible();
  await userEvent.click(page.getByRole("button", { name: "Continue" }));
  await expect.poll(async () => (await sent(app, "POST", path)).length).toBe(2);
  const [first, second] = (await app.requests()).filter((r) => r.path === path);
  expect(second?.headers["idempotency-key"]).toBe(first?.headers["idempotency-key"]);
});

it("shows the code of a refusal", async () => {
  await renderApp(<JobsRoute search={{}} onSearch={() => {}} onNavigate={() => {}} />, {
    "GET /api/v1/jobs": [{ status: 200, json: list }],
    [`POST ${path}`]: [{ status: 422, json: problem(422, "unsupported") }],
  });
  await userEvent.click(page.getByRole("button", { name: "Continue" }));
  await expect.element(page.getByText("unsupported")).toBeVisible();
});

it("opens, cancels and retries a run, and keeps the filters while it pages", async () => {
  const running = { ...attempt, id: "0190f000-0000-7000-8000-0000000000aa", state: "running" as const };
  const failed = { ...attempt, id: "0190f000-0000-7000-8000-0000000000bb", state: "failed" as const };
  const items = [running, failed].map((a) => ({ jobId: a.jobId, attempt: a }));
  const went: string[] = [];
  const searches: object[] = [];
  const app = await renderApp(
    <JobsRoute search={{ state: "failed", cursor: "c1" }} onSearch={(s) => searches.push(s)} onNavigate={(to) => went.push(to)} />,
    {
      "GET /api/v1/jobs": [{ status: 200, json: { items, nextCursor: "c2" } }],
      [`POST /api/v1/attempts/${running.id}/cancel`]: [{ status: 202, json: running }],
      [`POST /api/v1/attempts/${failed.id}/retry`]: [{ status: 202, json: jobResponse }],
    },
  );
  await userEvent.click(page.getByRole("button", { name: "Open" }).first());
  expect(went).toEqual([`/materials/runs/${running.id}`]);
  await userEvent.click(page.getByRole("button", { name: "Stop" }));
  await expect.poll(async () => (await sent(app, "POST", `/api/v1/attempts/${running.id}/cancel`)).length).toBe(1);
  await userEvent.click(page.getByRole("button", { name: "Run again" }));
  await expect.poll(async () => (await sent(app, "POST", `/api/v1/attempts/${failed.id}/retry`)).length).toBe(1);
  await userEvent.click(page.getByRole("button", { name: "Previous" }));
  await userEvent.click(page.getByRole("button", { name: "Next" }));
  await userEvent.selectOptions(page.getByLabelText("State"), "");
  await userEvent.selectOptions(page.getByLabelText("Kind"), "quantum");
  expect(searches).toEqual([
    { state: "failed" }, { state: "failed", cursor: "c2" }, {}, { state: "failed", edition: "quantum" },
  ]);
});

it("says that there are no runs, and that the list could not be read", async () => {
  await renderApp(<JobsRoute search={{}} onSearch={() => {}} onNavigate={() => {}} />, {
    "GET /api/v1/jobs": [{ status: 200, json: { items: [], nextCursor: null } }],
  });
  await expect.element(page.getByText("Runs you start appear here.")).toBeVisible();
  await cleanupApp();
  await renderApp(<JobsRoute search={{}} onSearch={() => {}} onNavigate={() => {}} />, {
    "GET /api/v1/jobs": [{ status: 422, json: problem(422, "unsupported") }],
  });
  await expect.element(page.getByText("Request failed")).toBeVisible();
});

it("says how many runs go at a time", async () => {
  await renderApp(<JobsRoute search={{}} onSearch={() => {}} onNavigate={() => {}} />, {
    "GET /api/v1/jobs": [{ status: 200, json: list }],
    "GET /api/v1/capabilities": [{ status: 200, json: { ...capabilities, queue: { ...capabilities.queue, slots: 2 } } }],
  });
  await expect.element(page.getByText(/^2 runs at a time\./)).toBeVisible();
});
