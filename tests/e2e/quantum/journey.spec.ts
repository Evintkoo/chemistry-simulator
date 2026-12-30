// The H2 starter, followed from the user document alone: only the labels it names in bold are clicked.
import { readFileSync } from "node:fs";
import { expect, test, type Page } from "@playwright/test";

const doc = readFileSync(new URL("../../../docs/user/quantum/h2-starter.md", import.meta.url), "utf8");
const labels = (text: string) => [...text.matchAll(/\*\*([^*]+)\*\*/g)].map((m) => m[1]!);

async function follow(page: Page, text: string, timeout: number) {
  await page.goto("/");
  let download = null;
  for (const name of labels(text)) {
    const control = page.getByRole("button", { name, exact: true })
      .or(page.getByRole("tab", { name, exact: true }))
      .or(page.getByRole("link", { name, exact: true }))
      .or(page.getByRole("radio", { name, exact: true }));
    // A tab appears once the run has a result view; a button once the step before it ended.
    await control.first().waitFor({ timeout });
    if (name === "Download ZIP") {
      [download] = await Promise.all([page.waitForEvent("download", { timeout }), control.first().click()]);
    } else {
      // A choice under the picture is a radio drawn as a button.
      await control.first().click({ force: name === "Electron density" });
    }
  }
  return download;
}

test("T-Q-S14 journey", async ({ page }) => {
  test.setTimeout(600_000);
  const started = Date.now();
  const download = await follow(page, doc, 300_000);
  expect(download, "the document ends in a download").not.toBeNull();
  expect(Date.now() - started).toBeLessThan(600_000);
  await test.info().attach("observed", { body: JSON.stringify({ journeySeconds: (Date.now() - started) / 1000 }) });
});

test("a label that is not on screen makes the journey fail", async ({ page }) => {
  const changed = doc.replace("**Electron density**", "**Electron cloud**");
  expect(changed).not.toBe(doc);
  await expect(follow(page, changed, 30_000)).rejects.toThrow(/Electron cloud|Timeout/);
});
