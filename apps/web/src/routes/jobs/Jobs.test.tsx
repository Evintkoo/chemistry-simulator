import { afterEach, expect, it } from "vitest";
import { page, userEvent } from "vitest/browser";
import { attemptCancelled, jobResponse } from "../../../../../tests/web/fixtures.ts";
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
  await userEvent.click(page.getByRole("button", { name: "Resume" }));
  await expect.element(page.getByText("unavailable")).toBeVisible();
  await userEvent.click(page.getByRole("button", { name: "Resume" }));
  await expect.poll(async () => (await sent(app, "POST", path)).length).toBe(2);
  const [first, second] = (await app.requests()).filter((r) => r.path === path);
  expect(second?.headers["idempotency-key"]).toBe(first?.headers["idempotency-key"]);
});

it("shows the code of a refusal", async () => {
  await renderApp(<JobsRoute search={{}} onSearch={() => {}} onNavigate={() => {}} />, {
    "GET /api/v1/jobs": [{ status: 200, json: list }],
    [`POST ${path}`]: [{ status: 422, json: problem(422, "unsupported") }],
  });
  await userEvent.click(page.getByRole("button", { name: "Resume" }));
  await expect.element(page.getByText("unsupported")).toBeVisible();
});
