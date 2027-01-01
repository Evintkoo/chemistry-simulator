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
      nav={<nav aria-label="Main"><a href="#home">Home</a></nav>}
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

test("the bar spans the page above the content; at 1440 the inspector stands beside it", async () => {
  const container = await show(1440);
  const header = one(container, "header").getBoundingClientRect();
  expect([header.top, header.width, header.height >= 56]).toEqual([0, document.documentElement.clientWidth, true]);
  expect(one(container, "main").getBoundingClientRect().left).toBe(0);
  expect(one(container, "aside").getBoundingClientRect().width).toBe(360);
});

test("below 1280 the inspector is hidden until opened, and Escape restores focus", async () => {
  const container = await show(768);
  expect(visible(one(container, "aside"))).toBe(false);
  const open = button(container, "Inspector");
  open.focus();
  await userEvent.keyboard("{Enter}");
  await expect.poll(() => visible(one(container, "aside"))).toBe(true);
  await userEvent.keyboard("{Escape}");
  await expect.poll(() => visible(one(container, "aside"))).toBe(false);
  expect(document.activeElement).toBe(open);
});

test("at 360 the inspector fills the screen", async () => {
  const container = await show(360);
  await userEvent.click(button(container, "Inspector"));
  const dialog = one(container, "dialog[open]");
  expect(dialog.getBoundingClientRect().width).toBe(window.innerWidth);
  expect(dialog.getBoundingClientRect().height).toBe(window.innerHeight);
  await userEvent.keyboard("{Escape}");
  await expect.poll(() => container.querySelector("dialog[open]")).toBeNull();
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
  expect(button(container, "Inspector").getBoundingClientRect().height).toBeGreaterThanOrEqual(44);
});

test("reduced motion removes transitions", async () => {
  await cdp().send("Emulation.setEmulatedMedia", { features: [{ name: "prefers-reduced-motion", value: "reduce" }] });
  const container = await show(1440);
  expect(getComputedStyle(one(container, "h1")).transitionDuration).toBe("0s");
});

test("the drawer closes by its button and when a link in it is followed", async () => {
  await page.viewport(768, 800);
  const { container } = renderThemed(
    <WorkbenchShell edition={null} topBar={{ breadcrumb: null, queueState: null }} nav={null}
      inspector={{ title: "Inspector", content: <><a href="#box" onClick={(e) => e.preventDefault()}>Box</a><p>Text</p></> }}>
      <h1>Title</h1>
    </WorkbenchShell>,
  );
  const open = () => userEvent.click(button(container, "Inspector"));
  const shut = () => expect.poll(() => container.querySelector("dialog[open]")).toBeNull();
  await open();
  await userEvent.click(one(container, "dialog p"));
  expect(container.querySelector("dialog[open]")).not.toBeNull();
  await userEvent.click(one(container, "dialog a"));
  await shut();
  await open();
  await userEvent.click(button(container, "Close"));
  await shut();
});

test("dragging the separator resizes the panel until the pointer is let go", async () => {
  const container = await show(1440);
  const separator = one(container, '[role="separator"]');
  const now = () => separator.getAttribute("aria-valuenow");
  const pointer = (type: string, clientY: number) => separator.dispatchEvent(new PointerEvent(type, { bubbles: true, pointerId: 1, clientY }));
  // A synthetic press has no active pointer to capture.
  separator.setPointerCapture = () => {};
  separator.focus();
  await userEvent.keyboard("a");
  pointer("pointermove", 400);
  expect(now()).toBe("240");
  pointer("pointerdown", 500);
  pointer("pointermove", 460);
  await expect.poll(now).toBe("280");
  pointer("pointerup", 460);
  pointer("pointermove", 300);
  expect(now()).toBe("280");
});
