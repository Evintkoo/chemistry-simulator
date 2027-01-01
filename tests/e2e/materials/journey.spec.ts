// M-S14 as a script: the tutorial alone, by keyboard alone, under ten minutes.
import { createHash } from "node:crypto";
import { readFileSync } from "node:fs";
import { expect, test, type Page } from "@playwright/test";
import { waitForState } from "../../integration/helpers/page.ts";
import { baseUrl } from "../../integration/helpers/stack.ts";
import { limits, tutorial } from "../../../apps/web/src/editions/materials/content.ts";

const doc = (name: string): string => readFileSync(new URL(`../../../docs/user/materials/${name}`, import.meta.url), "utf8");

test("T-M-S14 the user docs hold the tutorial steps and the model limits", () => {
  const headings = doc("tutorial.md").split("\n").filter((line) => line.startsWith("## ")).map((line) => line.slice(3));
  expect(headings).toEqual(tutorial.map((step) => step.title));
  const limitsText = doc("model-limits.md");
  for (const sentence of limits) expect(limitsText).toContain(sentence);
});

/** Presses Tab until the element is focused. */
async function tabTo(page: Page, role: "button" | "link" | "slider", name: string | RegExp): Promise<void> {
  const found = page.getByRole(role, { name, exact: typeof name === "string" });
  // The stage has a slider of its own above the measuring one in Details.
  const target = role === "slider" ? found.last() : found.first();
  await expect(target).toBeVisible();
  // Back to what lies before the focus, as a keyboard user does. Firefox, past the end of a page, goes on from the
  // last text field it visited and not from the top, so Tab alone never comes round to the title row.
  const behind = await target.evaluate((node) => document.activeElement !== null && document.activeElement !== document.body
    && (document.activeElement.compareDocumentPosition(node) & Node.DOCUMENT_POSITION_PRECEDING) !== 0);
  // WebKit reaches links with Alt+Tab.
  const step = behind ? "Shift+Tab" : "Tab";
  const tab = page.context().browser()!.browserType().name() === "webkit" ? `Alt+${step}` : step;
  for (let i = 0; i < 300 && !(await target.evaluate((node) => node === document.activeElement)); i++) await page.keyboard.press(tab);
  await expect(target).toBeFocused();
}

async function activate(page: Page, role: "button" | "link", name: string | RegExp): Promise<void> {
  await tabTo(page, role, name);
  await page.keyboard.press("Enter");
}

/** The stored material is folded under Analysis, opened from the keyboard. */
async function openAnalysis(page: Page): Promise<void> {
  const summary = page.locator('section[aria-label="Analysis"] > details > summary');
  await expect(summary).toBeVisible();
  for (let i = 0; i < 300 && !(await summary.evaluate((node) => node === document.activeElement)); i++) await page.keyboard.press("Tab");
  await expect(summary).toBeFocused();
  await page.keyboard.press("Enter");
}

/** The tabs are one tab stop; the arrow keys move inside it. */
async function openTab(page: Page, name: string): Promise<void> {
  const views = page.getByRole("tablist", { name: "Measurements" });
  const tab = views.getByRole("tab", { name, exact: true });
  const selected = views.getByRole("tab", { selected: true });
  await selected.focus();
  for (let i = 0; i < 8 && (await tab.getAttribute("aria-selected")) !== "true"; i++) {
    // The view is kept in the URL, so the selection follows the key a moment later.
    const before = await selected.textContent();
    await page.keyboard.press("ArrowRight");
    await expect(selected).not.toHaveText(before!);
  }
  await expect(tab).toHaveAttribute("aria-selected", "true");
}

test("T-M-S14 the tutorial by keyboard alone", async ({ page }) => {
  const started = Date.now();
  await page.goto(`${baseUrl}/materials/reference`);
  await activate(page, "button", "Start tutorial");
  await page.waitForURL(/\/experiments\/new/);

  await activate(page, "link", "My simulations");
  await activate(page, "button", /^Actions for Crystal melting( \d+)?$/);
  await activate(page, "link", "History");
  await activate(page, "link", "Atoms");
  await expect(page.getByTestId("atom-count")).toHaveAttribute("data-value", "256");

  await page.goBack();
  await activate(page, "link", "Set up a run");
  await activate(page, "button", "Run live");
  await page.waitForURL(/\/materials\/runs\//);
  await waitForState(page, "succeeded", 600_000);

  await openAnalysis(page);
  await openTab(page, "Trajectory");
  const step = page.getByTestId("frame_step");
  const first = await step.getAttribute("data-value");
  await tabTo(page, "slider", "Frame");
  await page.keyboard.press("ArrowRight");
  await expect(step).not.toHaveAttribute("data-value", first!);

  await openTab(page, "Results");
  await activate(page, "button", "Compute RDF");
  await expect(page.getByRole("group", { name: "Radial distribution function" })).toBeVisible({ timeout: 300_000 });

  await activate(page, "button", "Export");
  await activate(page, "button", "Start export");
  const link = page.getByRole("dialog").getByRole("link", { name: "Download ZIP" });
  await expect(link).toBeVisible({ timeout: 120_000 });
  const digest = await page.getByRole("dialog").locator("code").textContent();
  await tabTo(page, "link", "Download ZIP");
  const [download] = await Promise.all([page.waitForEvent("download"), page.keyboard.press("Enter")]);
  expect(createHash("sha256").update(readFileSync(await download.path())).digest("hex")).toBe(digest);
  expect(Date.now() - started).toBeLessThan(600_000);
});
