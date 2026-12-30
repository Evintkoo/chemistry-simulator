import type { Theme, Tokens } from "./themeCss.ts";

export type ColorPair = { readonly name: string; readonly fg: string; readonly bg: string };

function luminance(hex: string): number {
  const [r = 0, g = 0, b = 0] = [1, 3, 5].map((i) => {
    const c = Number.parseInt(hex.slice(i, i + 2), 16) / 255;
    return c <= 0.04045 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4;
  });
  return 0.2126 * r + 0.7152 * g + 0.0722 * b;
}

/** WCAG 2 contrast ratio of two #RRGGBB colors. */
export function contrastRatio(fg: string, bg: string): number {
  const a = luminance(fg);
  const b = luminance(bg);
  return (Math.max(a, b) + 0.05) / (Math.min(a, b) + 0.05);
}

const THEMES: readonly Theme[] = ["light", "dark"];
const EDITIONS = ["materials", "quantum"] as const;

function onSurfaces(t: Tokens, theme: Theme, colors: readonly (readonly [string, string])[]): ColorPair[] {
  return colors.flatMap(([name, fg]) =>
    (["canvas", "raised"] as const).map((surface) => ({
      name: `${name} on ${surface} (${theme})`,
      fg,
      bg: t.color[theme][surface],
    })),
  );
}

export function textPairs(t: Tokens): ColorPair[] {
  return THEMES.flatMap((theme) => {
    const c = t.color[theme];
    return [
      ...onSurfaces(t, theme, [
        ["ink", c.ink],
        ["inkMuted", c.inkMuted],
        ["success", c.success],
        ["warning", c.warning],
        ["danger", c.danger],
        ["info", c.info],
        ...EDITIONS.map((e) => [`accent ${e}`, t.accent[e][theme]] as const),
      ]),
      ...EDITIONS.map((e) => ({ name: `onAccent on accent ${e} (${theme})`, fg: c.onAccent, bg: t.accent[e][theme] })),
      ...EDITIONS.map((e) => ({ name: `onAccentFill on fill ${e} (${theme})`, fg: t.onAccentFill, bg: t.accentFill[e][theme] })),
    ];
  });
}

export function controlPairs(t: Tokens): ColorPair[] {
  return THEMES.flatMap((theme) =>
    onSurfaces(t, theme, [
      ["borderStrong", t.color[theme].borderStrong],
      ...EDITIONS.map((e) => [`focus ${e}`, t.accent[e][theme]] as const),
      ["orbital positive", t.orbital[theme].positive],
      ["orbital negative", t.orbital[theme].negative],
    ]),
  );
}

/** Text and controls on the dark stage, which looks the same in both themes. */
export function stagePairs(t: Tokens): { text: ColorPair[]; controls: ColorPair[] } {
  const on = (name: string, fg: string) =>
    (["canvas", "raised"] as const).map((surface) => ({ name: `${name} on stage ${surface}`, fg, bg: t.stage[surface] }));
  return {
    text: [...on("ink", t.stage.ink), ...on("inkMuted", t.stage.inkMuted), ...EDITIONS.flatMap((e) => on(`accent ${e}`, t.accent[e].dark))],
    controls: on("borderStrong", t.stage.borderStrong),
  };
}
