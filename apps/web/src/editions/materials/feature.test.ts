import { describe, expect, it } from "vitest";
import { buildRegistry } from "../../app/editionRegistry.ts";
import { attemptSucceeded } from "../../../../../tests/web/fixtures.ts";
import { composeFeatures, type Feature } from "./feature.ts";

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
