// Every route of both editions in three browsers, widths and themes, and a keyboard-only journey.
import { chromium, expect, firefox, test, webkit, type BrowserContext, type Page } from "@playwright/test";
import { api, unwrap } from "../integration/helpers/api.ts";
import { expectAccessible, waitForState, watchPage } from "../integration/helpers/page.ts";
import { BASE, shipped } from "./compose.ts";
import { seedAll, stopLiveRuns, type Seeded } from "./seed.ts";

const BROWSERS = { chromium, firefox, webkit };
const SIZES = [
  { name: "360", viewport: { width: 360, height: 800 } },
  { name: "768", viewport: { width: 768, height: 1024 } },
  { name: "1024", viewport: { width: 1024, height: 768 } },
  { name: "1440", viewport: { width: 1440, height: 900 } },
  // 200% zoom of a 1440 wide window.
  { name: "zoom", viewport: { width: 720, height: 450 }, deviceScaleFactor: 2 },
] as const;

let seeded: Seeded;
test.beforeAll(async () => {
  seeded = await seedAll();
});
test.afterAll(async () => {
  await stopLiveRuns(seeded);
});

async function visit(page: Page, route: string): Promise<void> {
  await page.goto(`${BASE}${route}`);
  await expect(page.getByRole("heading", { level: 1 })).toBeVisible();
  await expect(page.getByRole("main").locator(".ui-spinner")).toHaveCount(0, { timeout: 30_000 });
}

for (const [name, type] of Object.entries(BROWSERS)) {
  for (const theme of ["light", "dark"] as const) {
    test(`routes are accessible in ${name}, ${theme}`, async () => {
      test.setTimeout(3_600_000);
      const browser = await type.launch();
      try {
        for (const { name: size, ...options } of SIZES) {
          const context: BrowserContext = await browser.newContext({ ...options, colorScheme: theme });
          const page = await context.newPage();
          const watched = watchPage(page);
          for (const route of seeded.routes) {
            await visit(page, route);
            await test.step(`${size} ${route}`, () => expectAccessible(page));
          }
          watched.assertClean();
          await context.close();
        }
      } finally {
        await browser.close();
      }
    });
  }
}

async function press(page: Page, name: string): Promise<void> {
  const button = page.getByRole("button", { name, exact: true });
  await button.focus();
  await page.keyboard.press("Enter");
}

async function type(page: Page, label: string, text: string): Promise<void> {
  await page.getByLabel(label, { exact: true }).focus();
  await page.keyboard.press("ControlOrMeta+a");
  await page.keyboard.type(text);
}

test("keyboard journey: create, import, run, read, export", async ({ page }) => {
  const watched = watchPage(page);
  await visit(page, "/simulations");
  await press(page, "New simulation");
  const kind = page.getByRole("menuitem", { name: "Molecule", exact: true })
    .or(page.getByRole("button", { name: "Molecule", exact: true })).last();
  await kind.focus();
  await page.keyboard.press("Enter");
  await page.waitForURL(/\/quantum\/projects\/[^/]+\/experiments\/new$/);
  const project = new URL(page.url()).pathname.replace(/\/experiments\/new$/, "");

  await visit(page, `${project}/structure`);
  await page.getByLabel("Units in the file").focus();
  await page.keyboard.type("angstrom");
  await type(page, "Charge of the file", "0");
  await type(page, "Multiplicity of the file", "1");
  const chooser = page.waitForEvent("filechooser");
  // The file field itself is hidden: its button is what a keyboard reaches.
  await press(page, "Choose file");
  await (await chooser).setFiles({ name: "h2.xyz", mimeType: "text/plain", buffer: Buffer.from("2\nH2\nH 0 0 -0.37\nH 0 0 0.37\n") });
  await press(page, "Use this structure");
  await expect(page.getByText(/^Committed revision /)).toBeVisible();

  await visit(page, `${project}/experiments/new`);
  await press(page, "Run live");
  await page.waitForURL(/\/quantum\/runs\//);
  // A wait, not a budget: run times are judged by release_perf.py.
  await waitForState(page, "succeeded", 400_000);
  await expect(page.getByRole("main").getByText(/hartree|Eh/).first()).toBeVisible();

  await press(page, "Export");
  await press(page, "Start export");
  const link = page.getByRole("link", { name: "Download ZIP" });
  await expect(link).toBeVisible({ timeout: 120_000 });
  const download = page.waitForEvent("download");
  await link.focus();
  await page.keyboard.press("Enter");
  expect((await download).suggestedFilename()).toMatch(/\.zip$/);
  watched.assertClean();
});

test("reload, back and deep links keep the page", async ({ page }) => {
  const run = `/materials/runs/${seeded.examples.materials.md}`;
  await visit(page, run);
  const heading = await page.getByRole("heading", { level: 1 }).textContent();
  await page.reload();
  await expect(page.getByRole("heading", { level: 1 })).toHaveText(heading!);
  await visit(page, "/simulations");
  await page.goBack();
  await expect(page.getByRole("heading", { level: 1 })).toHaveText(heading!);
});

test("a stopped engine shows as stale and recovers without a second run", async ({ page }) => {
  await visit(page, `/materials/runs/${seeded.runs.running}`);
  const jobs = async () => (await unwrap(api().listJobs({ projectId: seeded.examples.materials.projectId }))).items.length;
  const before = await jobs();
  await shipped(["stop", "engine"]);
  try {
    await expect(page.getByRole("status").filter({ hasText: "The engine is not running" })).toBeVisible({ timeout: 30_000 });
    await page.waitForTimeout(30_000);
  } finally {
    await shipped(["start", "engine"]);
  }
  await expect(page.getByRole("status").filter({ hasText: "The engine is not running" })).toHaveCount(0, { timeout: 60_000 });
  await waitForState(page, "interrupted", 120_000);
  expect(await jobs()).toBe(before);
});
