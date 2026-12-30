import type tokensJson from "../tokens.json";

export type Tokens = typeof tokensJson;
export type Theme = "light" | "dark";

const kebab = (name: string): string => name.replace(/[A-Z]/g, (c) => `-${c.toLowerCase()}`);

function colorDeclarations(t: Tokens, theme: Theme): string[] {
  return [
    `color-scheme: ${theme};`,
    ...Object.entries(t.color[theme]).map(([name, value]) => `--${kebab(name)}: ${value};`),
    `--orbital-positive: ${t.orbital[theme].positive};`,
    `--orbital-negative: ${t.orbital[theme].negative};`,
    `--accent-materials: ${t.accent.materials[theme]};`,
    `--accent-quantum: ${t.accent.quantum[theme]};`,
  ];
}

const block = (selector: string, lines: readonly string[]): string =>
  `${selector} {\n${lines.map((line) => `  ${line}\n`).join("")}}\n`;

/** The text of theme.css (decision W6). data-theme and data-edition belong on the document element. */
export function renderThemeCss(t: Tokens): string {
  const scale = (name: string, values: readonly number[]) => values.map((v, i) => `--${name}-${i + 1}: ${v}px;`);
  const rootLines = [
    ...colorDeclarations(t, "light"),
    "--accent: var(--accent-materials);",
    `--font: ${t.font};`,
    ...scale("type", t.type),
    ...scale("space", t.space),
    ...scale("radius", t.radius),
    `--focus-width: ${t.focus.width}px;`,
    `--focus-offset: ${t.focus.offset}px;`,
    `--nav-width: ${t.nav}px;`,
    `--inspector-width: ${t.inspector}px;`,
  ];
  const dark = block(":root", colorDeclarations(t, "dark")).replace(/^(?=.)/gm, "  ");
  return [
    "/* Generated from tokens.json by renderThemeCss. Do not edit. */\n",
    block(":root", rootLines),
    `@media (prefers-color-scheme: dark) {\n${dark}}\n`,
    block('[data-theme="light"]', colorDeclarations(t, "light")),
    block('[data-theme="dark"]', colorDeclarations(t, "dark")),
    block('[data-edition="materials"]', ["--accent: var(--accent-materials);"]),
    block('[data-edition="quantum"]', ["--accent: var(--accent-quantum);"]),
    block("body", [
      "margin: 0;",
      "background: var(--canvas);",
      "color: var(--ink);",
      "font-family: var(--font);",
      "font-size: var(--type-2);",
      "line-height: 1.5;",
    ]),
    block(":focus-visible", [
      "outline: var(--focus-width) solid var(--accent);",
      "outline-offset: var(--focus-offset);",
    ]),
    block(".num", ["font-variant-numeric: tabular-nums;"]),
    block(".sr-only", [
      "position: absolute;",
      "width: 1px;",
      "height: 1px;",
      "overflow: hidden;",
      "clip-path: inset(50%);",
      "white-space: nowrap;",
    ]),
  ].join("\n");
}
