import { createServer, type Server } from "node:http";
import type { AddressInfo } from "node:net";
import { chromium, type Browser, type Page } from "@playwright/test";
import { afterAll, beforeAll, describe, expect, test } from "vitest";
import { expectAccessible, watchPage } from "../helpers/page.ts";

const CLEAN = "<h1>Title</h1>";
let server: Server;
let other: Server;
let browser: Browser;
let origin = "";
let otherOrigin = "";

/** `?body=` is the content of main; `?csp=1` adds a policy that refuses inline scripts. */
function serve(): Promise<Server> {
  return new Promise((done) => {
    const made = createServer((request, response) => {
      const url = new URL(request.url ?? "/", "http://localhost");
      if (url.pathname !== "/") return void response.writeHead(204).end();
      response.writeHead(200, {
        "content-type": "text/html",
        ...(url.searchParams.has("csp") ? { "content-security-policy": "default-src 'self'" } : {}),
      });
      response.end(`<!doctype html><html lang="en"><head><title>t</title></head><body><main>${url.searchParams.get("body")}</main></body></html>`);
    }).listen(0, "127.0.0.1", () => done(made));
  });
}
const originOf = (s: Server) => `http://127.0.0.1:${(s.address() as AddressInfo).port}`;

beforeAll(async () => {
  [server, other] = await Promise.all([serve(), serve()]);
  [origin, otherOrigin] = [originOf(server), originOf(other)];
  browser = await chromium.launch();
});
afterAll(async () => {
  await browser.close();
  server.close();
  other.close();
});

async function withPage(body: string, check: (page: Page, watch: { assertClean(): void }) => Promise<void>, csp = false): Promise<void> {
  const context = await browser.newContext({ viewport: { width: 800, height: 600 } });
  try {
    const page = await context.newPage();
    const watch = watchPage(page);
    await page.goto(`${origin}/?body=${encodeURIComponent(body)}${csp ? "&csp=1" : ""}`);
    await page.waitForLoadState("networkidle");
    await check(page, watch);
  } finally {
    await context.close();
  }
}

test("a clean page passes", async () => {
  await withPage(CLEAN, async (page, watch) => {
    await expectAccessible(page);
    watch.assertClean();
  });
});

describe("watchPage", () => {
  test.each([
    ["a console error", `${CLEAN}<script>console.error("boom")</script>`, false, "console error: boom"],
    ["a CSP violation", `${CLEAN}<script>1</script>`, true, "csp-violation script-src"],
  ])("throws on %s", async (_name, body, csp, message) => {
    await withPage(body, async (_page, watch) => {
      expect(() => watch.assertClean()).toThrow(message);
    }, csp);
  });
  test("throws on a request to a second port", async () => {
    await withPage(`${CLEAN}`, async (page, watch) => {
      await page.evaluate(`fetch("${otherOrigin}/x", { mode: "no-cors" })`);
      expect(() => watch.assertClean()).toThrow(`request to another origin: ${otherOrigin}`);
    });
  });
});

describe("expectAccessible", () => {
  test.each([
    ["two h1", `${CLEAN}<h1>Again</h1>`, "2 h1 elements"],
    ["an img without alt", `${CLEAN}<img src="/x.png">`, "axe image-alt"],
    ["a 2000 px wide element", `${CLEAN}<div style="width:2000px">x</div>`, "horizontal overflow"],
  ])("throws on %s", async (_name, body, message) => {
    await withPage(body, async (page) => {
      await expect(expectAccessible(page)).rejects.toThrow(message);
    });
  });
});
