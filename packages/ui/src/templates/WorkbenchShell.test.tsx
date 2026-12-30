import { afterEach, expect, test } from "vitest";
import { cdp, page, userEvent } from "vitest/browser";
import { cleanup, renderThemed } from "../testdata/render.tsx";
import { WorkbenchShell } from "./WorkbenchShell.tsx";

afterEach(async () => {
  cleanup();
  await cdp().send("Emulation.setTouchEmulationEnabled", { enabled: false });
  await cdp().send("Emulation.setEmulatedMedia", { features: [] });
});

async function show(width: number) {
  await page.viewport(width, 800);
  return renderThemed(
    <WorkbenchShell
      edition="materials"
      topBar={{ breadcrumb: "Materials", queueState: "0 running" }}
      nav={<a href="#projects">Projects</a>}
      inspector={{ title: "Inspector", content: <p>Box</p> }}
      bottom={{ title: "Events", content: <p>Sampling</p> }}
    >
      <h1 className="ui-tab">Title</h1>
    </WorkbenchShell>,
  ).container;
}

const one = (root: ParentNode, selector: string) => root.querySelector<HTMLElement>(selector)!;
const button = (root: ParentNode, name: string) => [...root.querySelectorAll("button")].find((b) => b.textContent === name)!;
const visible = (el: Element) => el.checkVisibility();

test.each([360, 768, 1024, 1440])("at %s px: landmarks once and no sideways scroll", async (width) => {
  const container = await show(width);
  for (const tag of ["header", "nav", "main", "aside"]) expect(container.querySelectorAll(tag), tag).toHaveLength(1);
  expect(document.documentElement.scrollWidth).toBeLessThanOrEqual(window.innerWidth);
});

test("at 1440 navigation and inspector are fixed", async () => {
  const container = await show(1440);
  expect(one(container, "nav").getBoundingClientRect().width).toBe(224);
  expect(one(container, "aside").getBoundingClientRect().width).toBe(320);
});

test("at 1024 the navigation is fixed", async () => {
  const container = await show(1024);
  expect(visible(one(container, "nav"))).toBe(true);
  expect(one(container, "nav").getBoundingClientRect().width).toBe(224);
  expect(visible(one(container, "aside"))).toBe(false);
});

test("at 768 both are hidden until opened, and Escape restores focus", async () => {
  const container = await show(768);
  expect(visible(one(container, "nav"))).toBe(false);
  expect(visible(one(container, "aside"))).toBe(false);
  const menu = button(container, "Menu");
  menu.focus();
  await userEvent.keyboard("{Enter}");
  await expect.poll(() => visible(one(container, "nav"))).toBe(true);
  await userEvent.keyboard("{Escape}");
  await expect.poll(() => visible(one(container, "nav"))).toBe(false);
  expect(document.activeElement).toBe(menu);
});

test("at 360 the menu and the inspector fill the screen", async () => {
  const container = await show(360);
  for (const name of ["Menu", "Inspector"]) {
    await userEvent.click(button(container, name));
    const dialog = one(container, "dialog[open]");
    expect(dialog.getBoundingClientRect().width).toBe(window.innerWidth);
    expect(dialog.getBoundingClientRect().height).toBe(window.innerHeight);
    await userEvent.keyboard("{Escape}");
    await expect.poll(() => container.querySelector("dialog[open]")).toBeNull();
  }
});

test("the first Tab lands on the skip link, which focuses main", async () => {
  const container = await show(1440);
  await userEvent.tab();
  expect(document.activeElement).toBe(one(container, ".ui-skip"));
  await userEvent.keyboard("{Enter}");
  expect(document.activeElement).toBe(one(container, "main"));
});

test("the separator resizes the bottom panel within its limits", async () => {
  const container = await show(1440);
  const separator = one(container, '[role="separator"]');
  const height = () => one(container, ".ui-bottom-body").style.height;
  const now = () => separator.getAttribute("aria-valuenow");
  expect(now()).toBe("240");
  separator.focus();
  await userEvent.keyboard("{ArrowUp}");
  await expect.poll(now).toBe("256");
  expect(height()).toBe("256px");
  await userEvent.keyboard("{ArrowDown}");
  await expect.poll(now).toBe("240");
  await userEvent.keyboard("{ArrowUp>40/}");
  await expect.poll(now).toBe("480");
  await userEvent.keyboard("{ArrowDown>40/}");
  await expect.poll(now).toBe("120");
});

test("controls are 44 px high on a coarse pointer", async () => {
  await cdp().send("Emulation.setTouchEmulationEnabled", { enabled: true, maxTouchPoints: 1 });
  const container = await show(360);
  expect(matchMedia("(pointer: coarse)").matches).toBe(true);
  expect(button(container, "Menu").getBoundingClientRect().height).toBeGreaterThanOrEqual(44);
});

test("reduced motion removes transitions", async () => {
  await cdp().send("Emulation.setEmulatedMedia", { features: [{ name: "prefers-reduced-motion", value: "reduce" }] });
  const container = await show(1440);
  expect(getComputedStyle(one(container, "h1")).transitionDuration).toBe("0s");
});
