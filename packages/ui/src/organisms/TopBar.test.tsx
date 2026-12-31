import { afterEach, expect, test } from "vitest";
import { page, userEvent } from "vitest/browser";
import { cleanup, renderThemed } from "../testdata/render.tsx";
import { TopBar } from "./TopBar.tsx";

afterEach(async () => {
  cleanup();
  await page.viewport(1280, 800);
});

const bar = (
  <TopBar
    links={[
      { label: "Home", href: "/", current: true },
      { label: "Compare", href: "/compare", current: false },
    ]}
    endLinks={[{ label: "Help", href: "/docs", current: false }]}
    running={{ text: "1 running", href: "/simulations?state=running" }}
  />
);

test("wide: the links are in the Main navigation and the page on screen is marked", async () => {
  await page.viewport(1280, 800);
  const { container } = renderThemed(bar);
  const nav = container.querySelector('nav[aria-label="Main"]')!;
  // What runs stands at the right, before Help.
  expect([...nav.querySelectorAll("a")].map((a) => a.textContent)).toEqual(["Home", "Compare", "●1 running", "Help"]);
  expect(nav.querySelector('[aria-current="page"]')!.textContent).toBe("Home");
  expect(container.querySelector(".ui-topbar-running")!.getAttribute("href")).toBe("/simulations?state=running");
  expect(getComputedStyle(container.querySelector(".ui-topbar-menu")!).display).toBe("none");
});

test("phone: the links are behind Menu", async () => {
  await page.viewport(390, 800);
  const { container } = renderThemed(bar);
  expect([...container.querySelectorAll("nav ul")].map((ul) => getComputedStyle(ul).display)).toEqual(["none", "none"]);
  expect(container.querySelector(".ui-topbar-running")!.checkVisibility()).toBe(true);
  await userEvent.click(container.querySelector('button[aria-label="Menu"]')!);
  expect([...container.querySelectorAll(".ui-popmenu-list a")].map((a) => a.textContent)).toEqual(["Home", "Compare", "Help"]);
});
