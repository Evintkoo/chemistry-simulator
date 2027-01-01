// Exports a run through the run page, the way a user does.
import { openView as openAnalysis } from "../../../integration/helpers/page.ts";
import { readFileSync } from "node:fs";
import { expect, type Page } from "@playwright/test";

export async function exportRun(page: Page): Promise<{ path: string; bytes: Buffer; sha256: string }> {
  await openAnalysis(page, "Summary");
  await page.getByRole("button", { name: "Export", exact: true }).click();
  const dialog = page.getByRole("dialog");
  await dialog.getByRole("button", { name: "Start export" }).click();
  await expect(dialog.getByText("Export ready")).toBeVisible({ timeout: 120_000 });
  const sha256 = (await dialog.locator("code").innerText()).trim();
  const [file] = await Promise.all([page.waitForEvent("download"), dialog.getByRole("link", { name: "Download ZIP" }).click()]);
  const path = (await file.path())!;
  return { path, bytes: readFileSync(path), sha256 };
}
