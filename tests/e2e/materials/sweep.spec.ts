import { expect, test, type Page } from "@playwright/test";
import { api, newProject, settle, unwrap } from "../../integration/helpers/api.ts";
import { baseUrl, stack } from "../../integration/helpers/stack.ts";
import { raw, seedStructure, shown } from "./world.ts";

const sweepButton = (page: Page) => page.getByRole("button", { name: "Submit sweep" });

async function designer(page: Page) {
  const project = await newProject("materials");
  const structureId = await seedStructure(project.id);
  await page.goto(`${baseUrl}/materials/projects/${project.id}/experiments/new`);
  await expect(page.getByRole("button", { name: "Run live", exact: true })).toBeVisible();
  return { pid: project.id, structureId };
}

async function grid(page: Page, temperatures: string, densities: string, seeds: string): Promise<void> {
  const studies = page.locator("details", { has: page.getByText("Studies: run many at once, or remove an atom") }).first();
  if (await studies.getAttribute("open") === null) await studies.locator("summary").first().click();
  await page.getByLabel("Temperatures (ε/kB)").fill(temperatures);
  await page.getByLabel("Densities (atoms per σ³)").fill(densities);
  await page.getByLabel("Seeds").fill(seeds);
}

const study = async (page: Page) => {
  await page.waitForURL(/\/materials\/studies\//);
  return unwrap(api().getStudy(new URL(page.url()).pathname.split("/").at(-1)!));
};

test("T-M-D07 T-M-A20 an interrupted point is a counted gap and retry adds one attempt", async ({ page, request }) => {
  const { pid } = await designer(page);
  await page.getByLabel("Steps", { exact: true }).fill("20000");
  await grid(page, "1.0, 1.5", "0.7,0.8", "11,12");
  await expect(page.getByTestId("sweep-point")).toHaveCount(8);

  const sent = page.waitForRequest((r) => r.method() === "POST" && r.url().endsWith("/api/v1/studies"));
  await sweepButton(page).click();
  const first = await sent;
  const created = await study(page);
  const replay = await request.post(first.url(), {
    data: first.postDataJSON(),
    headers: { Origin: new URL(baseUrl).origin, "Idempotency-Key": (await first.allHeaders())["idempotency-key"]! },
  });
  expect(((await replay.json()) as { id: string }).id).toBe(created.id);

  const jobs = await raw.jobs(pid);
  expect(jobs.jobs).toBe(8);
  expect(jobs.attempts).toHaveLength(8);
  expect(new Set(jobs.attempts.map((a) => a.configSha256)).size).toBe(8);

  await expect.poll(async () => (await raw.jobs(pid)).attempts.some((a) => a.state === "running"), { timeout: 120_000 }).toBe(true);
  const running = (await raw.jobs(pid)).attempts.find((a) => a.state === "running")!;
  await stack("kill", "worker");
  expect((await settle(running.id, 120_000)).state).toBe("interrupted");
  for (const attempt of jobs.attempts) await settle(attempt.id, 600_000);

  await page.reload();
  await expect(page.getByText("1 interrupted")).toBeVisible();
  const lost = created.points.find((p) => p.attempt.id === running.id)!;
  const lostCell = page.getByTestId(`cell-${lost.label.temperature}-${lost.label.density}`);
  await expect(lostCell.getByTestId("used")).toHaveAttribute("data-value", "1");
  await expect(lostCell.getByTestId("interval")).toHaveCount(0);

  const t = Math.tan(0.475 * Math.PI); // Student's t at 0.975 with one degree of freedom
  const now = await unwrap(api().getStudy(created.id));
  const pairs = new Map<string, typeof now.points>();
  for (const point of now.points) {
    const key = `${point.label.temperature}-${point.label.density}`;
    pairs.set(key, [...(pairs.get(key) ?? []), point]);
  }
  for (const [key, points] of pairs) {
    if (points.some((p) => p.attempt.state !== "succeeded" || p.attempt.validity !== "accepted")) continue;
    const [a, b] = await Promise.all(points.map(async (p) =>
      ((await raw.summary(p.attempt.id)) as Record<string, { value: number }>).potential_mean!.value));
    const mean = (a! + b!) / 2;
    const half = t * Math.sqrt(((a! - mean) ** 2 + (b! - mean) ** 2) / 1 / 2);
    const cell = page.getByTestId(`cell-${key}`);
    expect(Math.abs(await shown(cell.getByTestId(`mean-${key}`)) / mean - 1)).toBeLessThanOrEqual(1e-12);
    const interval = cell.getByTestId("interval");
    expect(Math.abs(Number(await interval.getAttribute("data-lo")) / (mean - half) - 1)).toBeLessThanOrEqual(1e-12);
    expect(Math.abs(Number(await interval.getAttribute("data-hi")) / (mean + half) - 1)).toBeLessThanOrEqual(1e-12);
  }

  // Only the unsuccessful point offers Retry.
  await expect(page.getByRole("button", { name: "Retry" })).toHaveCount(1);
  await page.getByRole("button", { name: "Retry" }).click();
  await expect.poll(async () => (await raw.jobs(pid)).attempts.length).toBe(9);
  expect((await raw.jobs(pid)).jobs).toBe(8);
  const retried = (await raw.jobs(pid)).attempts.at(-1)!;
  expect((await settle(retried.id, 600_000)).state).toBe("succeeded");
  await page.reload();
  await expect(lostCell.getByTestId("used")).toHaveAttribute("data-value", "2");
});

test("T-M-D07 a Monte Carlo sweep sets the sampler temperature", async ({ page }) => {
  const { pid } = await designer(page);
  await page.getByLabel("Template").selectOption("mc");
  await page.getByLabel("Moves", { exact: true }).fill("2000");
  await page.getByText("Advanced", { exact: true }).click();
  await page.getByLabel("Warmup moves").fill("500");
  await grid(page, "1.1", "0.8", "1,2");
  await sweepButton(page).click();
  await study(page);
  const { attempts } = await raw.jobs(pid);
  expect(attempts).toHaveLength(2);
  for (const attempt of attempts) {
    expect((await raw.config(attempt.id) as unknown as { sampler: { temperature: number } }).sampler.temperature).toBe(1.1);
  }
});

test("T-M-D07 a 65-point grid is refused by the form and by the API", async ({ page, request }) => {
  const { pid } = await designer(page);
  const densities = Array.from({ length: 13 }, (_, i) => (0.7 + i / 100).toFixed(2));
  await grid(page, "1,2,3,4,5", densities.join(","), "1");
  await expect(sweepButton(page)).toHaveAttribute("aria-disabled", "true");
  await expect(page.getByText(/at most 64/)).toBeVisible();

  await grid(page, "1", "0.8", "1");
  const sent = page.waitForRequest((r) => r.method() === "POST" && r.url().endsWith("/api/v1/studies"));
  await sweepButton(page).click();
  const first = await sent;
  await study(page);
  const before = (await raw.jobs(pid)).jobs;
  const refused = await request.post(first.url(), {
    data: { ...first.postDataJSON(), temperatures: [1, 2, 3, 4, 5], densities: densities.map(Number), seeds: [1] },
    headers: { Origin: new URL(baseUrl).origin, "Idempotency-Key": "sweep-65" },
  });
  expect(refused.status()).toBe(400);
  expect(((await refused.json()) as { code: string }).code).toBe("validation");
  expect((await raw.jobs(pid)).jobs).toBe(before);
});
