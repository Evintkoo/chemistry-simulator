// The real build on `vite preview`, with no API behind it.
import { expect, test, type Page } from "@playwright/test";

function consoleErrors(page: Page): string[] {
  const errors: string[] = [];
  page.on("console", (m) => {
    if (m.type() === "error" && !/\/(api|health)(\/|\b)/.test(`${m.text()} ${m.location().url}`)) errors.push(m.text());
  });
  page.on("pageerror", (e) => errors.push(e.message));
  return errors;
}

test("docs and about render, survive reload and go back", async ({ page }) => {
  const errors = consoleErrors(page);
  await page.goto("/docs");
  await expect(page.getByRole("heading", { level: 1, name: "Documentation" })).toBeVisible();
  await page.reload();
  await expect(page.getByRole("heading", { level: 1, name: "Documentation" })).toBeVisible();
  await page.getByRole("link", { name: "About" }).click();
  await expect(page.getByRole("heading", { level: 1, name: "About" })).toBeVisible();
  await page.goBack();
  await expect(page.getByRole("heading", { level: 1, name: "Documentation" })).toBeVisible();
  expect(errors).toEqual([]);
});

test("the skip link is first and an unknown path shows not found", async ({ page, browserName }) => {
  const errors = consoleErrors(page);
  await page.goto("/about");
  await expect(page.getByRole("heading", { level: 1, name: "About" })).toBeVisible();
  // WebKit reaches links with Alt+Tab.
  await page.keyboard.press(browserName === "webkit" ? "Alt+Tab" : "Tab");
  await expect(page.locator(":focus")).toHaveText(/skip/i);
  await page.goto("/no/such/page");
  await expect(page.getByRole("heading", { level: 1, name: "Page not found" })).toBeVisible();
  expect(errors).toEqual([]);
});
