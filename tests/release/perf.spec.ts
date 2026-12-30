// Interface budgets of the finished app (program T_UI, T_FPS), measured in Chrome with raw samples.
import { writeFileSync } from "node:fs";
import { chromium, expect, test, type Page } from "@playwright/test";
import { api, newProject, submit, settle, unwrap } from "../integration/helpers/api.ts";
import { fcc, h2, scfParameters } from "../integration/helpers/examples.ts";
import { BASE } from "./compose.ts";

const RUNS = 20;
const T_INTERACTIVE_MS = 3000;
const T_FEEDBACK_MS = 100;
const T_ROUTE_MS = 500;
const T_EVENT_MS = 1000;
const T_FPS = 30;

/** Nearest rank, as tools/release_perf.py. */
export function p95(csv: string): number {
  const values = csv.trim().split("\n").slice(1).map((line) => Number(line.split(",")[1])).sort((a, b) => a - b);
  return values[Math.ceil(0.95 * values.length - 1e-9) - 1]!;
}

const table = (values: number[]): string => ["run,ms", ...values.map((v, i) => `${i + 1},${v}`)].join("\n") + "\n";

test("the judge: two slow runs of 20 fail p95, one passes", () => {
  const fast = Array.from({ length: 18 }, () => 1000);
  expect(p95(table([...fast, 1000, 9000]))).toBeLessThanOrEqual(T_INTERACTIVE_MS);
  expect(p95(table([...fast, 9000, 9000]))).toBeGreaterThan(T_INTERACTIVE_MS);
});

// Frames in which something was drawn, counted in the page.
const COUNT_FRAMES = `(() => {
  let drawn = false;
  window.__frames = [];
  for (const name of ["drawArrays", "drawElements", "drawArraysInstanced", "drawElementsInstanced"]) {
    const original = WebGL2RenderingContext.prototype[name];
    WebGL2RenderingContext.prototype[name] = function (...args) { drawn = true; return original.apply(this, args); };
  }
  const tick = (time) => { if (drawn) window.__frames.push(time); drawn = false; requestAnimationFrame(tick); };
  requestAnimationFrame(tick);
})()`;

const median = (values: number[]): number => [...values].sort((a, b) => a - b)[Math.floor(values.length / 2)]!;

async function coldRuns(measure: (page: Page) => Promise<number>): Promise<number[]> {
  const browser = await chromium.launch({ channel: "chrome" });
  try {
    const samples: number[] = [];
    for (let i = 0; i < RUNS; i++) {
      const context = await browser.newContext();
      samples.push(await measure(await context.newPage()));
      await context.close();
    }
    return samples;
  } finally {
    await browser.close();
  }
}

function check(name: string, samples: number[], limit: number): void {
  const csv = table(samples);
  writeFileSync(test.info().outputPath(`${name}.csv`), csv);
  expect(samples).toHaveLength(RUNS);
  expect(p95(csv), name).toBeLessThanOrEqual(limit);
}

test("T-S13 finished app within budgets: start, feedback, route and event", async () => {
  test.setTimeout(1_800_000);
  const project = await newProject("quantum", "budgets");
  const structure = await unwrap(api().createStructure(project.id, { source: "inline", structure: h2(), parentId: null }));

  check("interactive", await coldRuns(async (page) => {
    const start = Date.now();
    await page.goto(`${BASE}/`);
    await expect(page.getByRole("button", { name: "Create project" })).not.toHaveAttribute("aria-disabled", "true");
    return Date.now() - start;
  }), T_INTERACTIVE_MS);

  check("route", await coldRuns(async (page) => {
    await page.goto(`${BASE}/`);
    const link = page.getByRole("link", { name: /Queue|Jobs/ }).first();
    await link.waitFor();
    const start = Date.now();
    await link.click();
    await page.waitForURL(/\/jobs/);
    await expect(page.getByRole("heading", { level: 1 })).toBeVisible();
    return Date.now() - start;
  }), T_ROUTE_MS);

  const attempts: string[] = [];
  check("feedback", await coldRuns(async (page) => {
    await unwrap(api().putDraft(project.id, { structure: null, recipe: null }, {
      ifMatch: (await unwrap(api().getDraft(project.id))).rowVersion,
    }));
    await page.goto(`${BASE}/quantum/projects/${project.id}/experiments/new`);
    const run = page.getByRole("button", { name: "Run", exact: true });
    await expect(run).not.toHaveAttribute("aria-disabled", "true");
    // Both clocks are the page's: from the click to the first DOM change that shows it.
    const ms = await run.evaluate((button: HTMLElement) => new Promise<number>((done) => {
      const start = performance.now();
      new MutationObserver((_, observer) => {
        observer.disconnect();
        requestAnimationFrame(() => done(performance.now() - start));
      }).observe(document.body, { subtree: true, childList: true, attributes: true });
      button.click();
    }));
    await page.waitForURL(/\/quantum\/runs\//);
    attempts.push(new URL(page.url()).pathname.split("/").at(-1)!);
    return ms;
  }), T_FEEDBACK_MS);
  for (const id of attempts) await settle(id, 120_000);

  check("event", await coldRuns(async (page) => {
    const job = await submit(project.id, { structureId: structure.id, action: "scf", seed: 1, inputs: [], parameters: scfParameters() });
    await page.goto(`${BASE}/quantum/runs/${job.attempt.id}`);
    await page.locator(".ui-badge", { hasText: /^Succeeded$/ }).first().waitFor();
    const shown = Date.now();
    const finished = (await unwrap(api().getAttempt(job.attempt.id))).finishedAt!;
    // The laptop runs both, so the server's clock and this one are the same.
    return Math.max(0, shown - Date.parse(finished));
  }), T_EVENT_MS);
});

async function largeStructure(): Promise<string> {
  const project = await newProject("materials", "ten thousand atoms");
  // 4 * 14^3 = 10,976 atoms.
  await unwrap(api().createStructure(project.id, { source: "inline", structure: fcc(14), parentId: null }));
  return `/materials/projects/${project.id}/structure`;
}

test("T-S13 finished app within budgets: orbit and idle", async () => {
  const route = await largeStructure();
  const browser = await chromium.launch({ channel: "chrome", headless: false });
  try {
    const page = await (await browser.newContext()).newPage();
    await page.addInitScript(COUNT_FRAMES);
    await page.goto(`${BASE}${route}`);
    const canvas = page.locator("canvas").first();
    await canvas.focus();
    await page.waitForTimeout(2000);
    await page.evaluate("window.__frames = []");
    const end = Date.now() + 10_000;
    while (Date.now() < end) await page.keyboard.press("ArrowRight");
    const times = await page.evaluate<number[]>("window.__frames");
    const intervals = times.slice(1).map((t, i) => t - times[i]!);
    writeFileSync(test.info().outputPath("frames.csv"), table(intervals));
    expect(intervals.length).toBeGreaterThan(0);
    expect(1000 / median(intervals)).toBeGreaterThanOrEqual(T_FPS);
    await page.waitForTimeout(1000);
    await page.evaluate("window.__frames = []");
    await page.waitForTimeout(2000);
    expect(await page.evaluate<number>("window.__frames.length")).toBe(0);
  } finally {
    await browser.close();
  }
});

test("T-S13 finished app within budgets: without WebGL the projection shows", async () => {
  const route = await largeStructure();
  const browser = await chromium.launch({ args: ["--disable-webgl", "--disable-webgl2"] });
  try {
    const page = await (await browser.newContext()).newPage();
    await page.goto(`${BASE}${route}`);
    await expect(page.locator("svg circle[data-id]").first()).toBeVisible();
    await expect(page.locator("canvas")).toHaveCount(0);
  } finally {
    await browser.close();
  }
});
