/// <reference path="../../../tests/web/commands.d.ts" />
import { afterEach, expect, test } from "vitest";
import { cdp } from "vitest/browser";
import "../theme.css";

const root = document.documentElement;
const read = () =>
  ["--accent", "--canvas", "--ink"].map((name) => getComputedStyle(root).getPropertyValue(name).trim()).join(" ");

const emulate = (value: "light" | "dark") =>
  cdp().send("Emulation.setEmulatedMedia", { features: [{ name: "prefers-color-scheme", value }] });

afterEach(async () => {
  delete root.dataset.theme;
  delete root.dataset.edition;
  await emulate("light");
});

test.each([
  ["light", "materials", "#A23A4B #F7F8FA #171C24"],
  ["dark", "materials", "#E7909D #171C24 #F7F8FA"],
  ["light", "quantum", "#285A9E #F7F8FA #171C24"],
  ["dark", "quantum", "#86B4F4 #171C24 #F7F8FA"],
])("%s theme, %s edition", (theme, edition, expected) => {
  root.dataset.theme = theme;
  root.dataset.edition = edition;
  expect(read()).toBe(expected);
});

test("without a theme attribute the system setting applies", async () => {
  root.dataset.edition = "quantum";
  await emulate("dark");
  expect(read()).toBe("#86B4F4 #171C24 #F7F8FA");
});
