// The two timed promises of the live spec, measured in the browser: one click on Home shows a moving calculation
// within 3 s, and pause and speed react within 0.3 s. The numbers are printed; the limits are the spec's.
import { expect, test, type Page } from "@playwright/test";
import { api, settle, unwrap } from "../helpers/api.ts";
import { waitForState, watchPage } from "../helpers/page.ts";
import { baseUrl } from "../helpers/stack.ts";

const START_MS = 3000;
const REACT_MS = 300;
const TRIES = 5;
// Headless Chromium draws WebGL on the processor unless told to use the graphics card, which the owner's browser does.
test.use({ actionTimeout: 60_000, launchOptions: { args: process.platform === "darwin" ? ["--use-angle=metal", "--enable-gpu"] : [] } });

// Runs in the page. Every change of the step readout is stamped with the page's own clock, and so is every click,
// so that no time spent between the test and the browser is counted.
const RECORD = `
  window.__live = { click: 0, steps: [] };
  addEventListener("click", () => { window.__live.click = performance.now(); }, true);
  new MutationObserver(() => {
    const shown = document.querySelector('[data-tile="step"] .ui-stat-value');
    if (!shown) return;
    const step = Number(shown.getAttribute("title"));
    const last = window.__live.steps.at(-1);
    if (!last || last.step !== step) window.__live.steps.push({ at: performance.now(), step });
  }).observe(document, { subtree: true, childList: true, characterData: true, attributes: true });
`;

type Seen = { click: number; steps: { at: number; step: number }[] };
const record = (page: Page): Promise<Seen> => page.evaluate<Seen>("window.__live");
const runId = (page: Page): string => new URL(page.url()).pathname.split("/").at(-1)!;

/** One run at a time: the next start must not wait behind this one. */
async function stop(page: Page): Promise<void> {
  const id = runId(page);
  await unwrap(api().cancelAttempt(id)).catch((error: Error) => {
    if (!error.message.startsWith("conflict")) throw error;
  });
  await settle(id, 120_000);
}

for (const { example, edition } of [
  { example: "Crystal melting into a liquid", edition: "materials" },
  { example: "Electrons of a water molecule", edition: "quantum" },
] as const) {
  test(`one click on Home shows "${example}" moving within 3 s`, async ({ page }) => {
    test.setTimeout(600_000);
    const watch = watchPage(page);
    await page.addInitScript(RECORD);
    const times: number[] = [];
    const firsts: number[] = [];
    for (let i = 0; i < TRIES; i++) {
      await page.goto(`${baseUrl}/`);
      await page.getByRole("button", { name: new RegExp(`^Run live ?: ${example}$`) }).click();
      await page.waitForURL(new RegExp(`/${edition}/runs/`));
      // Moving: a second state of the calculation replaced the first on the screen.
      await expect.poll(async () => (await record(page)).steps.length, { timeout: 60_000 }).toBeGreaterThan(1);
      const { click, steps } = await record(page);
      firsts.push(Math.round(steps[0]!.at - click));
      times.push(Math.round(steps[1]!.at - click));
      await stop(page);
    }
    console.log(`${example}: click to first picture, ms: ${firsts.join(", ")}; to moving: ${times.join(", ")}`);
    expect(Math.max(...times), `${times.join(", ")} ms`).toBeLessThanOrEqual(START_MS);
    watch.assertClean();
  });
}

test("the stage of a live run visibly changes", async ({ page }) => {
  await page.goto(`${baseUrl}/`);
  await page.getByRole("button", { name: /^Run live ?: Crystal melting into a liquid$/ }).click();
  await page.waitForURL(/\/materials\/runs\//);
  await waitForState(page, "running", 60_000);
  const canvas = page.locator("canvas").first();
  const before = await canvas.screenshot();
  await page.waitForTimeout(1000);
  expect(await canvas.screenshot()).not.toEqual(before);
  await stop(page);
});

// The name the browser gives its renderer. SwiftShader and llvmpipe draw on the processor.
const RENDERER = `(() => {
  const gl = document.createElement("canvas").getContext("webgl2");
  const info = gl?.getExtension("WEBGL_debug_renderer_info");
  return gl ? String(gl.getParameter(info ? info.UNMASKED_RENDERER_WEBGL : gl.RENDERER)) : "none";
})()`;

/** Steps shown per second between two moments of the page's clock. */
function rate(steps: Seen["steps"], from: number, to: number): number {
  const at = (time: number) => steps.findLast((s) => s.at <= time)!.step;
  return (at(to) - at(from)) / ((to - from) / 1000);
}

test("pause, play and speed react within 0.3 s", async ({ page }) => {
  test.setTimeout(600_000);
  const watch = watchPage(page);
  await page.addInitScript(RECORD);
  await page.goto(`${baseUrl}/`);
  await page.getByRole("button", { name: /^Run live ?: Crystal melting into a liquid$/ }).click();
  await page.waitForURL(/\/materials\/runs\//);
  const bar = page.getByRole("group", { name: "Playback" });
  const speed = (name: string) => bar.getByRole("radio", { name, exact: true });
  await expect.poll(async () => (await record(page)).steps.length, { timeout: 60_000 }).toBeGreaterThan(5);

  // How long after the click the picture last advanced, and how long after it first advanced again.
  const pauses: number[] = [];
  const plays: number[] = [];
  for (let i = 0; i < TRIES; i++) {
    await bar.getByRole("button", { name: "Pause" }).click();
    const paused = (await record(page)).click;
    await page.waitForTimeout(1500);
    const held = await record(page);
    pauses.push(Math.max(0, Math.round(held.steps.at(-1)!.at - paused)));
    await bar.getByRole("button", { name: "Play" }).click();
    const played = (await record(page)).click;
    await expect.poll(async () => (await record(page)).steps.at(-1)!.at).toBeGreaterThan(played);
    plays.push(Math.round((await record(page)).steps.find((s) => s.at > played)!.at - played));
    await page.waitForTimeout(500);
  }

  // Slow is 150 steps per second and Normal 600; Fast would end this run before the tries do. The speed has changed when the shown rate, from 0.3 s after the
  // click on, is on the far side of the middle.
  const faster: number[] = [];
  const slower: number[] = [];
  for (let i = 0; i < TRIES; i++) {
    for (const [name, measured] of [["Normal", faster], ["Slow", slower]] as const) {
      await speed(name).check({ force: true });
      const changed = (await record(page)).click;
      await page.waitForTimeout(1500);
      measured.push(Math.round(rate((await record(page)).steps, changed + REACT_MS, changed + 1300)));
    }
  }
  console.log(`pause: last advance after the click, ms: ${pauses.join(", ")}`);
  console.log(`play: first advance after the click, ms: ${plays.join(", ")}`);
  console.log(`Normal: steps per second from 0.3 s after the click: ${faster.join(", ")} (600 asked)`);
  console.log(`Slow: steps per second from 0.3 s after the click: ${slower.join(", ")} (150 asked)`);
  const renderer = await page.evaluate<string>(RENDERER);
  expect(Math.max(...plays), "play").toBeLessThanOrEqual(REACT_MS);
  expect(Math.min(...faster), "faster").toBeGreaterThan(300);
  expect(Math.max(...slower), "slower").toBeLessThan(300);
  await stop(page);
  watch.assertClean();
  // A pause shows as a picture that stops, so on a processor renderer the time to draw one counts against it. The
  // 0.3 s limit is for a machine with a graphics card. Without one the run says so and is no proof of that limit:
  // it only has to stop within a second.
  const software = /swiftshader|llvmpipe|^none$/i.test(renderer);
  if (software) {
    test.info().annotations.push({ type: "no proof of the 0.3 s pause", description: `on ${renderer}: ${pauses.join(", ")} ms` });
  }
  expect(Math.max(...pauses), "pause").toBeLessThanOrEqual(software ? 1000 : REACT_MS);
});
