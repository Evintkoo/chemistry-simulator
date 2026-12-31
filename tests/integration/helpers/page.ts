// Browser checks. Code that runs in the page is a constant string; every decision is made here.
import AxeBuilder from "@axe-core/playwright";
import type { Page } from "@playwright/test";
import type { AttemptState, Edition } from "@bstudio/contracts";
import { baseUrl } from "./stack.ts";

const CSP = "csp-violation ";
const CSP_LISTENER = `addEventListener("securitypolicyviolation", (e) => console.log("${CSP}" + e.violatedDirective))`;
const OVERFLOWS = "document.documentElement.scrollWidth > document.documentElement.clientWidth";
const RUN_TIMEOUT_MS = 30_000;

// The words of the run page's chip, written out so that the check does not read them from the product. A stored
// result is described by its verdict instead of its state.
const VERDICTS = ["Accepted", "Partial", "Invalid", "Not converged", "Unavailable"];
const STATE_WORDS: Record<AttemptState, readonly string[]> = {
  queued: ["Queued"], starting: ["Starting"], running: ["Running"], cancelling: ["Stopping"], finalizing: ["Storing"],
  succeeded: ["Finished", ...VERDICTS], failed: ["Failed", ...VERDICTS], cancelled: ["Stopped", ...VERDICTS],
  interrupted: ["Stopped early", ...VERDICTS], nonconverged: ["Not converged", ...VERDICTS],
};

/** The run's state on its page: the chip of the title, which carries the state, or the live stage's badge. */
export const stateBadge = (page: Page, state: AttemptState) =>
  page.locator(`[data-state="${state}"]`, { hasText: new RegExp(STATE_WORDS[state].join("|")) })
    .or(page.locator(`.live-badge[data-state="${state}"]`)).first();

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
  await page.locator("[data-state]:visible, .live-badge").first().waitFor({ timeout: RUN_TIMEOUT_MS });
}

/** The run's stored material is folded under Analysis. */
export async function openDetails(page: Page): Promise<void> {
  const details = page.locator('section[aria-label="Analysis"] > details');
  if ((await details.getAttribute("open")) === null) await details.locator(":scope > summary").click();
}

/** Opens one view of the Analysis: Data or Record, or a view among the Measurements. */
export async function openView(page: Page, name: string | RegExp): Promise<void> {
  await openDetails(page);
  const analysis = page.locator('section[aria-label="Analysis"]');
  const outer = typeof name === "string" && (name === "Data" || name === "Record");
  if (!outer) await analysis.getByRole("tab", { name: "Measurements", exact: true }).click();
  await analysis.getByRole("tab", { name, exact: typeof name === "string" }).click();
}

export async function waitForState(page: Page, state: AttemptState, timeoutMs: number): Promise<void> {
  await stateBadge(page, state).waitFor({ timeout: timeoutMs });
}
