// Every app route and every harness view under the policy: no violation and no request to another origin (H8).
import { expect, test, type Page } from "@playwright/test";

const POLICY = "default-src 'self'; script-src 'self'; style-src 'self'; worker-src 'self'; img-src 'self'; font-src 'self'; " +
  "connect-src 'self'; object-src 'none'; base-uri 'none'; form-action 'self'; frame-ancestors 'none'";
const ID = "11111111-1111-4111-8111-111111111111";
const APP_ROUTES = ["/", "/jobs", "/settings", "/docs", "/about", `/materials/projects/${ID}`, `/materials/runs/${ID}`,
  `/quantum/compare`, `/quantum/reference`, "/no/such/page"];
const HARNESS_VIEWS = ["home", "project", "jobs", "run", "compare", "settings", "docs", "about", "not-found",
  "viewport", "chart", "tooltip", "dialog", "mesh", "artifact"];
const HARNESS = "http://localhost:4185";

type Watch = { violations: string[]; errors: string[]; requests: string[] };

async function watch(page: Page): Promise<Watch> {
  const seen: Watch = { violations: [], errors: [], requests: [] };
  await page.exposeFunction("__violation", (text: string) => seen.violations.push(text));
  await page.addInitScript(() => {
    document.addEventListener("securitypolicyviolation", (e) =>
      void (window as unknown as { __violation(t: string): void }).__violation(`${e.violatedDirective} ${e.blockedURI}`));
  });
  page.on("console", (m) => {
    // Without an API behind the preview, its requests fail.
    if (m.type() === "error" && !/\/(api|health)(\/|\b)/.test(`${m.text()} ${m.location().url}`)) seen.errors.push(m.text());
  });
  page.on("pageerror", (e) => seen.errors.push(e.message));
  page.on("request", (r) => seen.requests.push(r.url()));
  return seen;
}

function check(seen: Watch, origin: string) {
  expect(seen.violations).toEqual([]);
  expect(seen.errors).toEqual([]);
  expect(seen.requests.length).toBeGreaterThan(0);
  expect(seen.requests.filter((u) => !u.startsWith(`${origin}/`) && !u.startsWith("blob:") && !u.startsWith("data:"))).toEqual([]);
}

test("the app sends the policy and breaks none of it", async ({ page }) => {
  const seen = await watch(page);
  for (const route of APP_ROUTES) {
    const response = await page.goto(route);
    expect(response?.headers()["content-security-policy"], route).toBe(POLICY);
    await expect(page.locator("h1, [role=status], [role=alert]").first()).toBeVisible();
    // The first thing seen may be "Loading". Leaving then aborts the page's chunk, which Firefox reports as an error
    // and the router answers with a reload that interrupts the next visit.
    await page.waitForLoadState("networkidle");
  }
  check(seen, "http://localhost:8085");
});

test("every harness view runs under the policy", async ({ page }) => {
  const seen = await watch(page);
  for (const view of HARNESS_VIEWS) {
    const response = await page.goto(`${HARNESS}/?view=${view}`);
    expect(response?.headers()["content-security-policy"], view).toBe(POLICY);
    await expect(page.locator("[data-ready]"), view).toBeAttached();
    // A browser without WebGL (Firefox on a machine without graphics) gets the flat view, under the same policy.
    if (view === "viewport" && !(await page.evaluate(() => document.createElement("canvas").getContext("webgl2") !== null))) {
      await expect(page.getByText("3D view is not available in this browser. Showing a flat view.")).toBeVisible();
      // three.js says on the console that it got no context; every other message still counts.
      const others = seen.errors.filter((e) => !e.startsWith("THREE.WebGLRenderer: "));
      seen.errors.splice(0, seen.errors.length, ...others);
    }
  }
  check(seen, HARNESS);
});

// F10: the instrument must be able to fail.
test("an inline style planted in the harness is caught", async ({ page }) => {
  const seen = await watch(page);
  await page.goto(`${HARNESS}/?view=about`);
  await expect(page.locator("[data-ready]")).toBeAttached();
  check(seen, HARNESS);
  await page.evaluate(() => document.body.insertAdjacentHTML("beforeend", '<p style="color:red">planted</p>'));
  await expect.poll(() => seen.violations.join()).toContain("style-src");
  expect(() => check(seen, HARNESS)).toThrow();
});
