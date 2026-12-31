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
    `--fill-materials: ${t.accentFill.materials[theme]};`,
    `--fill-quantum: ${t.accentFill.quantum[theme]};`,
    `--shadow-1: ${t.shadow[theme]["1"]};`,
    `--shadow-2: ${t.shadow[theme]["2"]};`,
  ];
}

const block = (selector: string, lines: readonly string[]): string =>
  `${selector} {\n${lines.map((line) => `  ${line}\n`).join("")}}\n`;

/** The text of theme.css (decision W6). data-theme and data-edition belong on the document element. */
export function renderThemeCss(t: Tokens): string {
  const scale = (name: string, values: readonly number[]) => values.map((v, i) => `--${name}-${i + 1}: ${v}px;`);
  const rootLines = [
    ...colorDeclarations(t, "light"),
    "--accent: var(--accent-quantum);",
    "--accent-fill: var(--fill-quantum);",
    `--on-accent-fill: ${t.onAccentFill};`,
    `--accent-stage: ${t.accent.quantum.dark};`,
    ...Object.entries(t.stage).map(([name, value]) => `--stage-${kebab(name)}: ${value};`),
    `--fast: ${t.motion.fast}ms;`,
    `--medium: ${t.motion.medium}ms;`,
    `--font: ${t.font};`,
    ...scale("type", t.type),
    ...scale("space", t.space),
    ...scale("radius", t.radius),
    `--focus-width: ${t.focus.width}px;`,
    `--focus-offset: ${t.focus.offset}px;`,
    `--type-13: ${t.typeDense}px;`,
    `--topbar: ${t.topbar}px;`,
    `--target: ${t.target.fine}px;`,
    `--inspector-width: ${t.inspector}px;`,
  ];
  const dark = block(":root", colorDeclarations(t, "dark")).replace(/^(?=.)/gm, "  ");
  return [
    "/* Generated from tokens.json by renderThemeCss. Do not edit. */\n",
    block(":root", rootLines),
    `@media (pointer: coarse) {\n  :root {\n    --target: ${t.target.coarse}px;\n  }\n}\n`,
    `@media (prefers-color-scheme: dark) {\n${dark}}\n`,
    block('[data-theme="light"]', colorDeclarations(t, "light")),
    block('[data-theme="dark"]', colorDeclarations(t, "dark")),
    block('[data-edition="materials"]', ["--accent: var(--accent-materials);", "--accent-fill: var(--fill-materials);", `--accent-stage: ${t.accent.materials.dark};`]),
    block('[data-edition="quantum"]', ["--accent: var(--accent-quantum);", "--accent-fill: var(--fill-quantum);", `--accent-stage: ${t.accent.quantum.dark};`]),
    // Everything inside a dark surface takes the stage colours, in both themes.
    block(".ui-dark", [
      "color-scheme: dark;",
      "--canvas: var(--stage-canvas);",
      "--raised: var(--stage-raised);",
      "--ink: var(--stage-ink);",
      "--ink-muted: var(--stage-ink-muted);",
      "--border: var(--stage-border);",
      "--border-strong: var(--stage-border-strong);",
      "--accent: var(--accent-stage);",
      `--on-accent: ${t.color.dark.onAccent};`,
      `--success: ${t.color.dark.success};`,
      `--warning: ${t.color.dark.warning};`,
      `--danger: ${t.color.dark.danger};`,
      `--info: ${t.color.dark.info};`,
      "color: var(--ink);",
    ]),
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
    block("h1, h2, h3, h4", ["margin: 0;", "font-weight: 650;", "line-height: 1.2;", "letter-spacing: -0.01em;", "text-wrap: balance;"]),
    block("h1", ["font-size: var(--type-4);"]),
    block("h2", ["font-size: var(--type-3);", "font-weight: 600;"]),
    block("h3", ["font-size: var(--type-2);", "font-weight: 600;"]),
    block("table", ["border-collapse: collapse;", "font-variant-numeric: tabular-nums;"]),
    block("th, td", ["padding: var(--space-2) var(--space-3);", "border-bottom: 1px solid var(--border);", "text-align: left;"]),
    block("th", ["color: var(--ink-muted);", "font-size: var(--type-1);", "font-weight: 600;"]),
    block("caption", ["padding: var(--space-2) 0;", "color: var(--ink-muted);", "text-align: left;"]),
    block("fieldset", ["min-width: 0;", "margin: 0;", "padding: var(--space-3);", "border: 1px solid var(--border);", "border-radius: var(--radius-2);"]),
    block("legend", ["padding: 0 var(--space-1);", "font-weight: 600;"]),
    block("summary", ["cursor: pointer;", "color: var(--ink-muted);"]),
    block("a", ["color: var(--accent);"]),
    block("figure", ["margin: 0;"]),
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
