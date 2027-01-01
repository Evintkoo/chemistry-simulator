// W06-10: health and not found.
import { randomUUID } from "node:crypto";
import { expect, test } from "@playwright/test";
import { stack } from "../helpers/stack.ts";
import { watchPage } from "../helpers/page.ts";

test("W06-10 T-M-S23 T-Q-S23 health and not found", async ({ page }) => {
  await page.goto("/about");
  await expect(page.getByText("database: passed")).toBeVisible();
  try {
    await stack("stop", "postgres");
    await expect(page.getByText("database: failed")).toBeVisible({ timeout: 10_000 });
  } finally {
    await stack("start", "postgres");
  }
  await expect(page.getByText("database: passed")).toBeVisible({ timeout: 60_000 });
  await page.goto(`/materials/runs/${randomUUID()}`);
  await expect(page.getByRole("heading", { level: 1, name: "Page not found" })).toBeVisible();
});

test("W06-10 a page on the live stack is clean", async ({ page }) => {
  const watch = watchPage(page);
  await page.goto("/about");
  await expect(page.getByText("engine: passed")).toBeVisible();
  watch.assertClean();
});
