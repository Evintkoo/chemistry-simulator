import { afterEach, expect, it } from "vitest";
import { page } from "vitest/browser";
import type { StudyResponse } from "@bstudio/contracts";
import { attemptRunning, attemptSucceeded, study } from "../../../../../../tests/web/fixtures.ts";
import { cleanupApp, renderApp } from "../../../app/testdata/app.tsx";
import { StudyProgress } from "./StudyProgress.tsx";

afterEach(cleanupApp);

const id = (n: number) => `0190f000-0000-7000-8000-0000000000c${n}`;
const point = (n: number, attempt: object) => ({ ...study.points[0]!, attempt: { ...attemptSucceeded, id: id(n), ...attempt } }) as StudyResponse["points"][number];
const queued = point(1, { state: "queued", validity: null });
const accepted = point(2, { state: "succeeded", validity: "accepted" });
const failed = point(3, { state: "failed", validity: null });
const partial = point(4, { state: "succeeded", validity: "partial" });
const waiting = (attemptId: string, paused: boolean) => ({
  status: 200,
  json: { ...attemptRunning, id: id(1), state: "queued", waitingFor: { attemptId, jobId: id(7), projectId: id(8), projectName: "Argon", edition: "materials", action: "md", state: "running", paused } },
});

it("counts the finished runs and says how many points are missing", async () => {
  const view = await renderApp(<StudyProgress points={[accepted, failed]} />);
  await expect.element(page.getByText("2 of 2 runs done")).toBeVisible();
  await expect.element(page.getByText("1 run failed; its point is missing.")).toBeVisible();
  view.rerender(<></>);
  await cleanupApp();
  await renderApp(<StudyProgress points={[failed, partial]} />);
  await expect.element(page.getByText("2 runs failed; their points are missing.")).toBeVisible();
});

it("says which run of something else holds the queue, and that it is paused", async () => {
  await renderApp(<StudyProgress points={[queued, accepted]} />, { [`GET /api/v1/attempts/${id(1)}`]: [waiting(id(9), true)] });
  await expect.element(page.getByText(/Waiting for a live run of Argon to finish, which is paused\./)).toBeVisible();
  await expect.element(page.getByRole("link", { name: "Open that run" })).toHaveAttribute("href", `/materials/runs/${id(9)}`);
});

it("says nothing of waiting while its own run holds the queue", async () => {
  const app = await renderApp(<StudyProgress points={[queued, accepted]} />, { [`GET /api/v1/attempts/${id(1)}`]: [waiting(id(2), false)] });
  await expect.poll(async () => (await app.requests()).some((r) => r.path === `/api/v1/attempts/${id(1)}`)).toBe(true);
  await expect.element(page.getByText("1 of 2 runs done")).toBeVisible();
  expect(page.getByText(/Waiting for/).query()).toBeNull();
});

it("does not call a running run paused", async () => {
  await renderApp(<StudyProgress points={[queued, accepted]} />, { [`GET /api/v1/attempts/${id(1)}`]: [waiting(id(9), false)] });
  await expect.element(page.getByText(/Waiting for a live run of Argon to finish\./)).toBeVisible();
});
