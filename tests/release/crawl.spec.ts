// FR-910: no visible control is dead. Every control of every route is used once on a fresh page.
import { fileURLToPath } from "node:url";
import { expect, test, type BrowserContext, type Page } from "@playwright/test";
import { BASE } from "./compose.ts";
import { seedAll, stopLiveRuns, type Seeded } from "./seed.ts";

const CONTROLS = [
  "button", "a[href]", "summary", "input:not([type=hidden])", "select", "textarea",
  ...["button", "link", "menuitem", "tab", "checkbox", "radio", "switch", "combobox", "slider", "textbox", "spinbutton"]
    .map((role) => `[role=${role}]`),
].join(", ");
const WINDOW_MS = 2000;

type Control = { label: string; disabled: boolean; reason: string; exempt: boolean; kind: string; hasLaterAction: boolean };

const describe = (page: Page, index: number): Promise<Control> =>
  page.locator(CONTROLS).nth(index).evaluate((element) => {
    const input = element as HTMLInputElement;
    const role = element.getAttribute("role");
    const tag = element.tagName.toLowerCase();
    const describedBy = (element.getAttribute("aria-describedby") ?? "").split(" ")
      .map((id) => document.getElementById(id)?.textContent ?? "").join(" ");
    const kind = tag === "select" || role === "combobox" ? "choose"
      : role === "slider" || input.type === "range" ? "slide"
      : tag === "textarea" || role === "textbox" || role === "spinbutton" || (tag === "input" && ["text", "number", "search", ""].includes(input.type)) ? "type"
      : input.type === "file" ? "file" : "click";
    return {
      label: `${role ?? tag} "${(element.getAttribute("aria-label") ?? element.textContent ?? "").trim() || input.labels?.[0]?.textContent?.trim() || element.id}"`,
      disabled: input.disabled === true || element.getAttribute("aria-disabled") === "true",
      reason: `${describedBy}${element.getAttribute("aria-description") ?? ""}${element.getAttribute("title") ?? ""}`.trim(),
      // The selected tab, radio or navigation link has nothing left to do.
      exempt: element.getAttribute("aria-selected") === "true" || element.getAttribute("aria-current") === "page" ||
        ((input.type === "radio" || role === "radio") && (input.checked || element.getAttribute("aria-checked") === "true")),
      kind,
      // A field's value counts when something in its form can read it afterwards.
      hasLaterAction: element.closest("form, section, dialog, [role=group]")?.querySelector("button") != null,
    };
  });

/** Everything that may change when a control does something, without focus and live regions. */
async function observe(page: Page): Promise<string> {
  const dom = await page.evaluate(async () => {
    const copy = document.body.cloneNode(true) as HTMLElement;
    for (const live of copy.querySelectorAll("[data-live], script")) live.remove();
    const fields = [...document.querySelectorAll("input[type=checkbox], input[type=radio], details")]
      .map((e) => String((e as HTMLInputElement).checked ?? (e as HTMLDetailsElement).open));
    let clipboard = "";
    try {
      clipboard = await navigator.clipboard.readText();
    } catch {
      // Not every browser allows reading it.
    }
    const open = document.querySelectorAll("dialog[open], [role=menu], [role=dialog], :popover-open").length;
    const invalid = document.querySelectorAll("[aria-invalid=true], [role=alert]").length;
    return JSON.stringify([location.href, scrollX, scrollY, copy.innerHTML, fields, open, invalid, clipboard]);
  });
  const canvases = await Promise.all((await page.locator("canvas").all()).map(async (c) => (await c.screenshot()).toString("base64")));
  return dom + canvases.join();
}

async function activate(page: Page, index: number, control: Control): Promise<{ valueChanged: boolean }> {
  const target = page.locator(CONTROLS).nth(index);
  const value = () => target.evaluate((e) => (e as HTMLInputElement).value ?? e.getAttribute("aria-valuenow") ?? "");
  if (control.kind === "choose") {
    const before = await value();
    const options = await target.locator("option").evaluateAll((all) => all.map((o) => (o as HTMLOptionElement).value));
    await target.selectOption(options.find((o) => o !== before) ?? before);
    return { valueChanged: (await value()) !== before };
  }
  if (control.kind === "slide" || control.kind === "type") {
    const before = await value();
    if (control.kind === "slide") await target.press("ArrowRight");
    else await target.fill(before === "1" ? "2" : "1");
    return { valueChanged: (await value()) !== before };
  }
  await target.click({ force: true });
  return { valueChanged: false };
}

/** The dead controls of one page, as "label: why". */
async function crawl(context: BrowserContext, url: string): Promise<string[]> {
  const page = await context.newPage();
  const requests: string[] = [];
  const signs: string[] = [];
  page.on("request", (r) => requests.push(`${r.method()} ${new URL(r.url()).pathname}`));
  page.on("filechooser", () => signs.push("filechooser"));
  page.on("download", () => signs.push("download"));
  page.on("dialog", (d) => {
    signs.push("dialog");
    void d.dismiss();
  });
  const load = async () => {
    // A new document each time, also when only the fragment differs.
    await page.goto("about:blank");
    await page.goto(url);
    await expect(page.locator("h1")).toBeVisible();
    await expect(page.locator(".ui-spinner")).toHaveCount(0, { timeout: 30_000 });
  };
  await load();
  const count = await page.locator(CONTROLS).count();
  const dead: string[] = [];
  for (let index = 0; index < count; index++) {
    await load();
    if (index >= (await page.locator(CONTROLS).count()) || !(await page.locator(CONTROLS).nth(index).isVisible())) continue;
    const control = await describe(page, index);
    if (control.disabled) {
      if (control.reason === "") dead.push(`${control.label}: disabled without a reason`);
      continue;
    }
    if (control.exempt) continue;
    // What an idle window of this page sends by itself.
    let from = requests.length;
    await page.waitForTimeout(WINDOW_MS);
    const idle = new Set(requests.slice(from));
    const before = await observe(page);
    from = requests.length;
    signs.length = 0;
    const { valueChanged } = await activate(page, index, control);
    await page.waitForTimeout(WINDOW_MS);
    const did = signs.length > 0 || requests.slice(from).some((r) => !idle.has(r)) || (await observe(page)) !== before ||
      (valueChanged && control.hasLaterAction);
    if (!did) dead.push(`${control.label}: does nothing`);
    else if ((await page.locator("h1", { hasText: "Page not found" }).count()) > 0) dead.push(`${control.label}: leads to a missing page`);
  }
  await page.close();
  return dead;
}

test("the crawl reports exactly the dead controls of the fixture", async ({ context }) => {
  const url = new URL("fixtures/dead-control.html", import.meta.url).href;
  expect(fileURLToPath(url)).toContain("dead-control");
  expect((await crawl(context, url)).sort()).toEqual([
    'a "Goes nowhere": leads to a missing page',
    'button "Blocked without a reason": disabled without a reason',
    'button "Does nothing": does nothing',
  ]);
});

let seeded: Seeded;

test("no control of the app is dead", async ({ context }) => {
  test.setTimeout(14_400_000);
  seeded = await seedAll();
  await context.grantPermissions(["clipboard-read", "clipboard-write"], { origin: BASE });
  const dead: string[] = [];
  try {
    for (const route of seeded.routes) {
      dead.push(...(await crawl(context, `${BASE}${route}`)).map((d) => `${route} ${d}`));
    }
  } finally {
    await stopLiveRuns(seeded);
  }
  expect(dead).toEqual([]);
});
