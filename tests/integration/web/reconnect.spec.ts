// W06-03: a page that loses its server says so and, on return, shows every event exactly once.
import { expect, test, type Page } from "@playwright/test";
import { api, newProject, settle, submit, unwrap } from "../helpers/api.ts";
import { fcc, mdParameters } from "../helpers/examples.ts";
import { openRun, openView, waitForState, stateBadge } from "../helpers/page.ts";
import { stack } from "../helpers/stack.ts";

/** The page lists metrics events as "Step N"; their `seq` is not rendered. */
const shown = (page: Page) => page.locator('ol[aria-label="Events"] li').allTextContents();

const sent = async (attemptId: string) =>
  (await stack("sql", `select body->>'step' from app.events where attempt_id = '${attemptId}' and kind = 'metrics' order by seq`))
    .split("\n").filter((l) => l !== "").map((step) => `Step ${step}`);

/** Minutes of work with few frames, so that it is still running after a 30 s outage. */
const OUTLASTS_THE_TEST = {
  ...mdParameters(1_000_000),
  sampling: { warmup_steps: 0, thermo_stride: 1000, trajectory_stride: 10_000 },
};

async function start(seed: number) {
  const project = await newProject("materials", "W06-03");
  const structure = await unwrap(api().createStructure(project.id, { source: "inline", structure: fcc(4), parentId: null }));
  const job = await submit(project.id, { structureId: structure.id, action: "md", seed, parameters: OUTLASTS_THE_TEST, inputs: [] });
  running = job.attempt.id;
  return { projectId: project.id, attemptId: job.attempt.id };
}

let running: string | null = null;
test.afterEach(async () => {
  if (running !== null) await api().cancelAttempt(running);
  running = null;
});

for (const [outage, restore, done] of [["stop", "start", "stopped"], ["pause", "unpause", "paused"]] as const) {
  test(`W06-03 T-M-S21 stale and resume after the server is ${done}`, async ({ page }) => {
    const { projectId, attemptId } = await start(outage === "stop" ? 1 : 2);
    const jobs = async () => (await unwrap(api().listJobs({ projectId }))).items.length;
    const before = await jobs();
    await openRun(page, "materials", attemptId);
    await waitForState(page, "running", 60_000);
    await expect(page.getByRole("button", { name: "Stop", exact: true })).toBeEnabled();
    try {
      await stack(outage, "app");
      await expect(page.getByText("Stale", { exact: true }).first()).toBeVisible({ timeout: 20_000 });
      await expect(page.getByText(/Last confirmed/).first()).toBeVisible();
      await expect(page.getByText("Server not reachable").first()).toBeVisible();
      await expect(page.getByRole("button", { name: "Stop", exact: true })).toHaveCount(0);
      await page.waitForTimeout(30_000 - 20_000); // an outage of the length the plan states
    } finally {
      await stack(restore, "app");
    }
    // After three stream errors the page polls and tries the stream again every 60 s (plan 05).
    // A live connection shows no badge of its own: the warnings leave.
    await expect(page.getByText("Stale", { exact: true })).toHaveCount(0, { timeout: 90_000 });
    expect(await jobs()).toBe(before);
    await unwrap(api().cancelAttempt(attemptId));
    await settle(attemptId, 30_000);
    await waitForState(page, "cancelled", 30_000);

    const expected = await sent(attemptId);
    expect(expected.length).toBeGreaterThan(1);
    await openView(page, "Record");
    await expect.poll(() => shown(page)).toEqual(expected);
    // The comparison must notice one missing event.
    expect(await shown(page)).not.toEqual(expected.slice(1));
  });
}

test("W06-03 a finished run streams once and survives reload, back and reopening", async ({ page, context }) => {
  const { projectId, attemptId } = await start(3);
  await openRun(page, "materials", attemptId);
  await page.close();
  const reopened = await context.newPage();
  await openRun(reopened, "materials", attemptId);
  await expect(stateBadge(reopened, "running").or(stateBadge(reopened, "succeeded")).first()).toBeVisible();
  await unwrap(api().cancelAttempt(attemptId));
  await settle(attemptId, 30_000);

  const ids = [...(await (await fetch(api().eventsUrl(attemptId, 0))).text()).matchAll(/^id: ?(\d+)$/gm)].map((m) => Number(m[1]));
  const seqs = (await stack("sql", `select seq from app.events where attempt_id = '${attemptId}' order by seq`)).trim().split("\n").map(Number);
  expect(ids).toEqual(seqs);

  const expected = await sent(attemptId);
  await reopened.reload();
  await openView(reopened, "Record");
  await expect.poll(() => shown(reopened)).toEqual(expected);
  await reopened.goto(`/materials/projects/${projectId}?view=history`);
  await reopened.goBack();
  await openView(reopened, "Record");
  await expect.poll(() => shown(reopened)).toEqual(expected);
});
