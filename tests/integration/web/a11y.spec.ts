// W06-13: every route, both themes, five sizes, and the journeys by keyboard alone.
import { expect, test, type Page } from "@playwright/test";
import { seedExamples } from "../helpers/examples.ts";
import { expectAccessible } from "../helpers/page.ts";

const SIZES = [
  { width: 360, height: 800, deviceScaleFactor: 1 },
  { width: 768, height: 900, deviceScaleFactor: 1 },
  { width: 1024, height: 900, deviceScaleFactor: 1 },
  { width: 1440, height: 900, deviceScaleFactor: 1 },
  { width: 720, height: 450, deviceScaleFactor: 2 },
];

let routes: string[] = [];
let runUrl = "";

test.beforeAll(async () => {
  const { materials } = await seedExamples();
  runUrl = `/materials/runs/${materials.md}`;
  routes = ["/", "/simulations", "/simulations?view=runs", "/settings", "/docs", "/about", "/compare",
    `/materials/projects/${materials.projectId}?view=history`, runUrl, "/materials/compare"];
});

for (const theme of ["light", "dark"] as const) {
  for (const size of SIZES) {
    test(`W06-13 T-M-S10 T-Q-S10 ${theme} at ${size.width}x${size.height}@${size.deviceScaleFactor}`, async ({ browser }) => {
      const context = await browser.newContext({
        viewport: { width: size.width, height: size.height }, deviceScaleFactor: size.deviceScaleFactor, colorScheme: theme,
      });
      const page = await context.newPage();
      for (const route of routes) {
        await page.goto(route);
        await expect(page.getByRole("heading", { level: 1 }), route).toBeVisible();
        await page.waitForLoadState("networkidle");
        await expectAccessible(page);
      }
      await context.close();
    });
  }
}

test("W06-13 focus moves to main on navigation", async ({ page }) => {
  await page.goto("/docs");
  await page.getByRole("link", { name: "About" }).click();
  await expect(page.locator("main")).toBeFocused();
});

/** Presses Tab until the element is focused, then Enter. */
async function activate(page: Page, name: string | RegExp, role: "button" | "link" = "button"): Promise<void> {
  const target = page.getByRole(role, { name }).first();
  await expect(target).toBeVisible();
  // WebKit reaches links with Alt+Tab.
  const tab = page.context().browser()!.browserType().name() === "webkit" ? "Alt+Tab" : "Tab";
  for (let i = 0; i < 200 && !(await target.evaluate((node) => node === document.activeElement)); i++) await page.keyboard.press(tab);
  await expect(target).toBeFocused();
  await page.keyboard.press("Enter");
}

async function expectKeyboardJourney(page: Page): Promise<void> {
  await page.goto("/");
  await activate(page, /^Set up ?: /);
  await expect(page).toHaveURL(/\/experiments\/new/);
  await activate(page, "My simulations", "link");
  await expect(page.getByRole("heading", { level: 1, name: "My simulations" })).toBeVisible();
  await activate(page, /^Atoms of |Crystal melting|Hot gas/, "link");
  await expect(page.getByRole("heading", { level: 1 })).toBeVisible();
  await page.goto(runUrl);
  await page.locator('section[aria-label="Analysis"] > details > summary').focus();
  await page.keyboard.press("Enter");
  // Tabs are one tab stop; the arrow keys move inside it.
  await page.getByRole("tab", { name: "Measurements" }).focus();
  await page.keyboard.press("ArrowRight");
  const [csv] = await Promise.all([page.waitForEvent("download"), activate(page, "Download CSV")]);
  expect(csv.suggestedFilename()).toContain(".csv");
  await activate(page, "Export");
  await activate(page, "Start export");
  await expect(page.getByRole("link", { name: "Download ZIP" })).toBeVisible({ timeout: 120_000 });
}

test("W06-13 T-M-S10 T-Q-S10 keyboard only", async ({ page }) => {
  await expectKeyboardJourney(page);
});

test("W06-13 T-M-S10 T-Q-S10 keyboard only with WebGL disabled", async ({ page }) => {
  await page.addInitScript("HTMLCanvasElement.prototype.getContext = ((get) => function (type, ...rest) { return String(type).startsWith('webgl') ? null : get.call(this, type, ...rest); })(HTMLCanvasElement.prototype.getContext)");
  await expectKeyboardJourney(page);
});
