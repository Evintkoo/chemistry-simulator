// W06-12: a web build older or newer than the API asks for a refresh and never reloads by itself.
import { expect, test } from "@playwright/test";
import { stack } from "../helpers/stack.ts";

const PROMPT = "A new version is available";

test("W06-12 refresh prompt @dev-stack", async ({ page }) => {
  await page.goto("/");
  await expect(page.getByRole("heading", { level: 1, name: "Watch atoms and electrons being calculated" })).toBeVisible();
  await expect(page.getByText(PROMPT)).toHaveCount(0);
  try {
    await stack("app-version", "e2e-new");
    let navigations = 0;
    await page.goto("/");
    await expect(page.getByText(PROMPT)).toBeVisible();
    page.on("framenavigated", () => (navigations += 1));
    await page.waitForTimeout(5000); // the claim is that nothing happens in this time
    expect(navigations).toBe(0);
  } finally {
    await stack("app-version", "dev");
  }
  await page.goto("/");
  await expect(page.getByRole("heading", { level: 1, name: "Watch atoms and electrons being calculated" })).toBeVisible();
  await expect(page.getByText(PROMPT)).toHaveCount(0);
});
