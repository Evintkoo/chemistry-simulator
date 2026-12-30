import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { expect, test } from "vitest";
import { tokens } from "./index.ts";
import { renderThemeCss } from "./themeCss.ts";

const themeCssPath = fileURLToPath(new URL("../theme.css", import.meta.url));

test("tokens hold the spec sizes and accents", () => {
  expect(tokens.type).toEqual([12, 14, 16, 20, 28, 36]);
  expect(tokens.space).toEqual([4, 8, 12, 16, 24, 32, 48]);
  expect(tokens.radius).toEqual([4, 8, 12]);
  expect(tokens.accent).toEqual({
    materials: { light: "#A23A4B", dark: "#E7909D" },
    quantum: { light: "#285A9E", dark: "#86B4F4" },
  });
});

test("theme.css is the rendered tokens", () => {
  expect(readFileSync(themeCssPath, "utf8")).toBe(renderThemeCss(tokens));
});
