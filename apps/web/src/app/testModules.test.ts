import { expect, it } from "vitest";
import { frozen, moduleWith } from "./testModules.ts";

it("overrides only what it is given and freezes deeply", () => {
  const m = moduleWith({ edition: "quantum" });
  expect([m.edition, m.title, m.navItems()]).toEqual(["quantum", "Probe", []]);
  const value = frozen({ a: { b: [1] } });
  expect([Object.isFrozen(value.a), Object.isFrozen(value.a.b)]).toEqual([true, true]);
});

it("has pages, views and starters that give nothing", () => {
  const m = moduleWith();
  expect([(m.pages.study as (p: { studyId: string }) => null)({ studyId: "s" }), m.views({} as never, {} as never), m.compareContent({} as never, []), m.parseRunExtras({}), m.parseCompareExtras({})])
    .toEqual([null, [], null, {}, {}]);
});
