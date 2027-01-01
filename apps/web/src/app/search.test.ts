import { describe, expect, it } from "vitest";
import { parseCompareRouteSearch, parseCompareSearch, parseJobsSearch, parseProjectsSearch, parseRunRouteSearch, parseRunSearch } from "./search.ts";
import { moduleWith } from "./testModules.ts";

const ID_A = "11111111-1111-4111-8111-111111111111";
const ID_B = "22222222-2222-4222-8222-222222222222";
const ids = Array.from({ length: 17 }, (_, i) => `00000000-0000-4000-8000-${String(i).padStart(12, "0")}`);

describe("search", () => {
  it("parses the run search", () => {
    expect(parseRunSearch({ frame: "-1", view: 7 })).toEqual({});
    expect(parseRunSearch({ view: "data", frame: "3" })).toEqual({ view: "data", frame: 3 });
    expect(parseRunSearch({ frame: "1.5" })).toEqual({});
    // A default written here would be written into the address, after the page is up.
    expect(parseRunSearch({})).toEqual({});
    expect(parseRunSearch({ frame: "0" })).toEqual({});
    expect(parseCompareSearch({})).toEqual({});
  });

  it("merges edition extras and keeps the shared keys", () => {
    const m = moduleWith({ parseRunExtras: (q): Record<string, string | number> => (q.iso === "0.02" ? { iso: 0.02, view: "x" } : {}) });
    expect(parseRunRouteSearch({ view: "data", frame: "3", iso: "0.02", junk: "1" }, new Map([["quantum", m]])))
      .toEqual({ view: "data", frame: 3, iso: 0.02 });
    const c = moduleWith({ parseCompareExtras: (q): Record<string, string> => (typeof q.analysis === "string" ? { analysis: q.analysis, runs: "x" } : {}) });
    expect(parseCompareRouteSearch({ runs: ID_A, analysis: ID_B }, new Map([["materials", c]])))
      .toEqual({ runs: [ID_A], analysis: ID_B });
  });

  it("drops bad jobs values and keeps a valid triple", () => {
    expect(parseJobsSearch({ state: "nope", edition: 7, cursor: ["a"] })).toEqual({});
    expect(parseJobsSearch({ state: "failed", edition: "quantum", cursor: "c1" })).toEqual({ state: "failed", edition: "quantum", cursor: "c1" });
  });

  it("parses the projects search", () => {
    expect(parseProjectsSearch({ q: 5, archived: "yes", deleted: true })).toEqual({ q: "", archived: false, deleted: true });
  });

  it("keeps at most 16 distinct run ids", () => {
    expect(parseCompareSearch({ runs: ids }).runs).toEqual(ids.slice(0, 16));
    expect(parseCompareSearch({ runs: [ID_A, "x", ID_A] }).runs).toEqual([ID_A]);
    expect(parseCompareSearch({ runs: ID_A }).runs).toEqual([ID_A]);
  });
});
