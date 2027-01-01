import { afterEach, describe, expect, it } from "vitest";
import { page } from "vitest/browser";
import { cleanupApp, renderApp } from "../../app/testdata/app.tsx";
import { buildRegistry } from "../../app/editionRegistry.ts";
import { attemptSucceeded, comparison } from "../../../../../tests/web/fixtures.ts";
import { composeFeatures, type Feature } from "./feature.ts";

afterEach(cleanupApp);

const Probe = () => null;
const live = { series: [], warnings: [], connectivity: { status: "live" as const, lastConfirmedAt: 0 } };
const view = (id: string) => ({ id, label: id, content: null });
const probe = (name: string, feature: Feature): [string, { default: Feature }] => [`./features/${name}.tsx`, { default: feature }];
const compose = (...features: [string, { default: Feature }][]) => composeFeatures(Object.fromEntries(features));

describe("composeFeatures", () => {
  it("concatenates views in file order", () => {
    const { module } = compose(probe("b", { views: () => [view("second")] }), probe("a", { views: () => [view("first")] }));
    expect(module.views(attemptSucceeded, live).map((v) => v.id)).toEqual(["first", "second"]);
  });

  it.each([
    ["view", () => compose(probe("a", { views: () => [view("x")] }), probe("b", { views: () => [view("x")] }))
      .module.views(attemptSucceeded, live)],
    ["study kind", () => compose(probe("a", { study: { kind: "sweep", component: Probe } }),
      probe("b", { study: { kind: "sweep", component: Probe } }))],
    ["search parameter", () => compose(probe("a", { parseRunExtras: () => ({ mode: "a" }) }),
      probe("b", { parseRunExtras: () => ({ mode: "b" }) })).module.parseRunExtras({})],
  ])("throws on a duplicate %s", (what, act) => {
    expect(act).toThrow(`duplicate ${what}`);
  });

  it("names every missing slot of an empty set", () => {
    expect(composeFeatures({}).missing).toEqual(["structure", "experiment", "reference", "compare", "study:sweep", "study:vacancy"]);
  });

  it("is accepted by the edition registry", async () => {
    const module = (await import("./index.ts")).default;
    expect(buildRegistry({ "../editions/materials/index.ts": { default: module } }).get("materials")).toBe(module);
  });
});

it("the real module has every workflow and every materials component has a story", () => {
  const found = import.meta.glob<{ default: Feature }>(["./features/*.tsx", "!./features/*.test.tsx"], { eager: true });
  expect(composeFeatures(found).missing).toEqual([]);
  const stories = Object.values(import.meta.glob<string>("./ui/*.stories.tsx", { eager: true, query: "?raw", import: "default" }));
  for (const n of [1, 2, 3, 4, 5, 6, 7, 8]) {
    expect(stories.some((text) => text.includes(`title: "DS-DM0${n}/`)), `DS-DM0${n}`).toBe(true);
  }
});

it("is called by its plan name", () => {
  expect(composeFeatures({}).module.title).toBe("B-Mat");
});

const words = (text: string) => () => <p>{text}</p>;

it("renders what the features register, and says what an empty set lacks", async () => {
  const empty = composeFeatures({}).module;
  const full = compose(
    probe("a", {
      structurePage: words("editor"), experimentPage: words("designer"), referencePage: words("limits"),
      compareContent: (_, names) => <p>compared {names.join(" ")}</p>,
      setup: () => <p>setup</p>, studySheet: () => <p>sheet</p>, replay: () => <p>replayed</p>,
      views: () => [{ id: "v", label: "V", content: <p>view</p> }],
      designerPanel: { order: 2, component: words("second panel") },
      parseRunExtras: () => ({ mode: "a" }), parseCompareExtras: () => ({ rdf: "b" }),
    }),
    probe("b", { designerPanel: { order: 1, component: words("first panel") }, setup: () => null }),
  ).module;
  const run = attemptSucceeded;
  const props = { onPreview: () => {}, onRun: () => {} } as never;
  expect(empty.setup!(run, props)).toBeNull();
  expect(empty.studySheet!(run, props)).toBeNull();
  expect(empty.replay!(run, props)).toBeNull();
  expect(empty.parseRunExtras({})).toEqual({});
  expect(full.parseRunExtras({})).toEqual({ mode: "a" });
  expect(full.parseCompareExtras({})).toEqual({ rdf: "b" });
  expect(full.navItems()).toEqual([{ label: "Reference", to: "/materials/reference" }]);
  const Missing = empty.pages.structure;
  const Editor = full.pages.structure;
  const Reference = full.pages.reference!;
  const Experiment = full.pages.experiment;
  const StudyPage = full.pages.study!;
  await renderApp(<>
    <Missing projectId="p" />
    <Editor projectId="p" />
    <Reference />
    <Experiment projectId="p" />
    <StudyPage studyId="gone" />
    {empty.compareContent(comparison, [])}
    {full.compareContent(comparison, ["A", "B"])}
    {full.setup!(run, props)}
    {full.studySheet!(run, props)}
    {full.replay!(run, props)}
    {full.views(run, live)[0]!.content}
  </>);
  for (const text of ["This edition has no structure editor.", "This edition has no comparison view.", "editor", "limits", "designer", "compared A B", "setup", "sheet", "replayed", "view"]) {
    await expect.element(page.getByText(text, { exact: true })).toBeVisible();
  }
});

it("refuses two features for one slot", () => {
  expect(() => compose(probe("a", { referencePage: Probe }), probe("b", { referencePage: Probe }))).toThrow("duplicate referencePage");
});
