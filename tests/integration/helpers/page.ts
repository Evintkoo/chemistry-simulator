// Browser checks. Code that runs in the page is a constant string; every decision is made here.
import AxeBuilder from "@axe-core/playwright";
import type { Page } from "@playwright/test";
import type { AttemptState, Edition } from "@bstudio/contracts";
import { baseUrl } from "./stack.ts";

const CSP = "csp-violation ";
const CSP_LISTENER = `addEventListener("securitypolicyviolation", (e) => console.log("${CSP}" + e.violatedDirective))`;
const OVERFLOWS = "document.documentElement.scrollWidth > document.documentElement.clientWidth";
const RUN_TIMEOUT_MS = 30_000;

// The badge words of the run page, written out so that the check does not read them from the product.
const STATE_WORDS: Record<AttemptState, string> = {
  queued: "Queued", starting: "Starting", running: "Running", cancelling: "Cancelling", finalizing: "Finalizing",
  succeeded: "Succeeded", failed: "Failed", cancelled: "Cancelled", interrupted: "Interrupted", nonconverged: "Not converged",
};

/** Call before the first navigation: the origin of the first request is the only one allowed. */
export function watchPage(page: Page): { assertClean(): void } {
  const problems: string[] = [];
  let origin: string | null = null;
  page.on("request", (request) => {
    const url = new URL(request.url());
    if (url.protocol === "data:" || url.protocol === "blob:") return;
    origin ??= url.origin;
    if (url.origin !== origin) problems.push(`request to another origin: ${url.origin}`);
  });
  page.on("console", (message) => {
    if (message.text().startsWith(CSP)) problems.push(message.text());
    else if (message.type() === "error") problems.push(`console error: ${message.text()}`);
  });
  page.on("pageerror", (error) => problems.push(`page error: ${error.message}`));
  // Playwright sends calls in order, so the listener is in place for a later goto.
  page.addInitScript(CSP_LISTENER).catch((error: Error) => problems.push(`init script: ${error.message}`));
  return {
    assertClean() {
      if (problems.length > 0) throw new Error(`page is not clean:\n${problems.join("\n")}`);
    },
  };
}

/** No serious or critical axe violation, one `h1`, no horizontal overflow. */
export async function expectAccessible(page: Page): Promise<void> {
  const { violations } = await new AxeBuilder({ page }).analyze();
  const problems = violations
    .filter((v) => v.impact === "serious" || v.impact === "critical")
    .map((v) => `axe ${v.id}: ${v.nodes.map((n) => n.target.join(" ")).join(", ")}`);
  const headings = await page.locator("h1").count();
  if (headings !== 1) problems.push(`${headings} h1 elements`);
  if (await page.evaluate<boolean>(OVERFLOWS)) problems.push("horizontal overflow");
  if (problems.length > 0) throw new Error(`page is not accessible:\n${problems.join("\n")}`);
}

export async function openRun(page: Page, edition: Edition, attemptId: string): Promise<void> {
  await page.goto(`${baseUrl}/${edition}/runs/${attemptId}`);
  await page.locator(".ui-badge").first().waitFor({ timeout: RUN_TIMEOUT_MS });
}

export async function waitForState(page: Page, state: AttemptState, timeoutMs: number): Promise<void> {
  await page.locator(".ui-badge", { hasText: new RegExp(`^${STATE_WORDS[state]}$`) }).first().waitFor({ timeout: timeoutMs });
}
