// FR-13, F8, A21: every component has a titled story, every design-system ID has a component behind it, and every
// story is run with its accessibility check.
import { mkdirSync, mkdtempSync, readdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { basename, dirname, join, relative } from "node:path";
import { fileURLToPath } from "node:url";
import { afterEach, describe, expect, it } from "vitest";

const ids = (prefix: string, last: number) => Array.from({ length: last }, (_, i) => `DS-${prefix}${String(i + 1).padStart(2, "0")}`);
/** The shared IDs of plan 05 and the domain IDs of the two blueprints. */
const REQUIRED = [...ids("A", 2), ...ids("M", 3), ...ids("O", 5), ...ids("T", 1), ...ids("P", 1), ...ids("DM", 8), ...ids("DQ", 8)];

const TITLE = /^DS-(?:[AMOTP]|D[MQ])\d\d\/(\w+)$/;

const walk = (dir: string): string[] => {
  let entries;
  try {
    entries = readdirSync(dir, { withFileTypes: true });
  } catch {
    return [];
  }
  return entries.flatMap((e) => (e.isDirectory() ? (e.name === "node_modules" ? [] : walk(join(dir, e.name))) : [join(dir, e.name)]));
};

/** The folders whose components need a story, relative to the repository. */
function componentFiles(root: string): string[] {
  const editions = walk(join(root, "apps/web/src/editions")).filter((f) => /\/editions\/\w+\/ui\//.test(f));
  return [...walk(join(root, "packages/ui/src")), ...walk(join(root, "packages/ui-science/src")), ...editions]
    .filter((f) => f.endsWith(".tsx") && !/\.(test|stories)\.tsx$/.test(f) && !f.includes("/testdata/"));
}

function storyViolations(root: string, requiredIds: readonly string[]): string[] {
  const read = (file: string) => readFileSync(file, "utf8");
  const found: string[] = [];
  const stories = [...walk(join(root, "packages")), ...walk(join(root, "apps/web/src"))].filter((f) => f.endsWith(".stories.tsx"));
  const titled = new Map<string, string>();
  for (const file of stories) {
    const at = relative(root, file);
    const text = read(file);
    const title = /\btitle:\s*"(DS-[^"]*|[A-Z]\w*\d\d\/[^"]*)"/.exec(text)?.[1];
    if (title === undefined || !TITLE.test(title)) found.push(`${at}: the story title is not <DS-ID>/<Component>`);
    else titled.set(title, at);
    if (!/^(packages\/(ui|ui-science)\/src|apps\/web\/src\/(editions\/\w+\/ui|routes))\//.test(at)) {
      found.push(`${at}: Storybook does not load a story here`);
    }
    if (/a11y:\s*\{[^}]*(disable:\s*true|test:\s*"(off|todo)")/.test(text)) found.push(`${at}: the accessibility check is switched off`);
  }
  const storied = new Set([...titled.keys()].map((t) => TITLE.exec(t)![1]!));

  const named = new Set<string>();
  for (const file of componentFiles(root)) {
    // A component file bears the component's name; lower-case files hold hooks and contexts.
    const name = basename(file, ".tsx");
    if (!/^[A-Z]/.test(name) || !/^export (default )?(async )?(function|const) [A-Z]/m.test(read(file))) continue;
    named.add(name);
    if (!storied.has(name)) found.push(`${relative(root, file)}: no story titled <DS-ID>/${name}`);
  }
  for (const file of walk(join(root, "apps/web/src/routes")).filter((f) => f.endsWith(".tsx") && !/\.(test|stories)\.tsx$/.test(f))) {
    for (const [, component] of read(file).matchAll(/^export (?:default )?function ([A-Z]\w*)/gm)) named.add(component!);
    for (const [, view] of read(file).matchAll(/^export function (\w+)View\b/gm)) {
      named.add(view!);
      if (!storied.has(view!) && !storied.has(`${view}View`)) found.push(`${relative(root, file)}: no story titled <DS-ID>/${view}`);
    }
  }
  for (const [title, at] of titled) {
    const component = TITLE.exec(title)![1]!;
    if (!named.has(component) && !named.has(component.replace(/View$/, ""))) found.push(`${at}: ${title} names no component`);
  }
  for (const id of requiredIds) {
    if (![...titled.keys()].some((t) => t.startsWith(`${id}/`))) found.push(`${id}: no story`);
  }
  return found.sort();
}

const repository = fileURLToPath(new URL("../../", import.meta.url));
const temporary: string[] = [];
afterEach(() => temporary.splice(0).forEach((d) => rmSync(d, { recursive: true, force: true })));

/** A small repository of real component sources with the given stories, by title and path. */
function tree(stories: Record<string, string> = {}, extra: Record<string, string> = {}): string {
  const root = mkdtempSync(join(tmpdir(), "guards-"));
  temporary.push(root);
  const put = (path: string, text: string) => {
    mkdirSync(dirname(join(root, path)), { recursive: true });
    writeFileSync(join(root, path), text);
  };
  const real = "apps/web/src/editions/materials/ui/LatticeParameters.tsx";
  put(real, readFileSync(join(repository, real), "utf8"));
  for (const [path, title] of Object.entries(stories)) put(path, `export default { title: "${title}" };\n`);
  for (const [path, text] of Object.entries(extra)) put(path, text);
  return root;
}
const STORY = "apps/web/src/editions/materials/ui/LatticeParameters.stories.tsx";
const COMPONENT = "apps/web/src/editions/materials/ui/LatticeParameters.tsx";
const MISSING = `${COMPONENT}: no story titled <DS-ID>/LatticeParameters`;

describe("storyViolations", () => {
  it("reports a component without a story and accepts a titled one", () => {
    expect(storyViolations(tree(), [])).toEqual([MISSING]);
    expect(storyViolations(tree({ [STORY]: "DS-DM01/LatticeParameters" }), ["DS-DM01"])).toEqual([]);
  });

  it("rejects a title without its ID, and a required ID without a story", () => {
    expect(storyViolations(tree({ [STORY]: "DM01/LatticeParameters" }), ["DS-DM02"])).toEqual(
      [MISSING, `${STORY}: the story title is not <DS-ID>/<Component>`, "DS-DM02: no story"].sort());
  });

  it("reports views and package components without a story, and a story without a component", () => {
    const root = tree({ [STORY]: "DS-DM01/LatticeParameters", "apps/web/src/routes/jobs/Gone.stories.tsx": "DS-P01/Gone" }, {
      "apps/web/src/routes/jobs/Jobs.tsx": "export function JobsView() { return null; }\n",
      "packages/ui/src/atoms/Loose.tsx": "export function Loose() { return null; }\n",
      "packages/ui-science/src/plot/Bare.tsx": "export const Bare = () => null;\n",
    });
    expect(storyViolations(root, [])).toEqual([
      "apps/web/src/routes/jobs/Gone.stories.tsx: DS-P01/Gone names no component",
      "apps/web/src/routes/jobs/Jobs.tsx: no story titled <DS-ID>/Jobs",
      "packages/ui-science/src/plot/Bare.tsx: no story titled <DS-ID>/Bare",
      "packages/ui/src/atoms/Loose.tsx: no story titled <DS-ID>/Loose",
    ]);
  });

  it("reports a story Storybook would not run, or one with the accessibility check off", () => {
    const outside = "apps/web/src/features/live/LatticeParameters.stories.tsx";
    const off = tree({}, {
      [STORY]: 'export default { title: "DS-DM01/LatticeParameters", parameters: { a11y: { test: "off" } } };\n',
      [outside]: 'export default { title: "DS-DM01/LatticeParameters" };\n',
    });
    expect(storyViolations(off, [])).toEqual([
      `${STORY}: the accessibility check is switched off`,
      `${outside}: Storybook does not load a story here`,
    ].sort());
  });
});

describe("this repository", () => {
  it("has a story for every component and every design-system ID", () => {
    expect(storyViolations(repository, REQUIRED)).toEqual([]);
  });

  it("runs every story with the accessibility check as an error", () => {
    const main = readFileSync(join(repository, "apps/web/.storybook/main.ts"), "utf8");
    for (const glob of ["packages/{ui,ui-science}/src/**/*.stories.tsx", "src/editions/*/ui/**/*.stories.tsx", "src/routes/**/*.stories.tsx"]) {
      expect(main).toContain(glob);
    }
    expect(readFileSync(join(repository, "apps/web/.storybook/preview.tsx"), "utf8")).toMatch(/a11y: \{ test: "error" \}/);
  });
});
