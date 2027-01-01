import { expect, it } from "vitest";
import { appendFrame, emptyHistory, type FrameFacts } from "./liveData.ts";
import { driftWords, seeing } from "./explain.ts";

const history = (action: string, values: Record<string, number>[]) => values.reduce(
  (h, v, i) => appendFrame(h, { seq: i + 1, kind: action === "scf" ? "density" : "atoms", action, step: i, total: 10, values: v } satisfies FrameFacts),
  emptyHistory);

it("states the drift of a conserved total energy as a number", () => {
  const md = history("md", [{ total: -1000, kinetic: 400 }, { total: -1000.2, kinetic: 450 }]);
  expect(driftWords(md)).toBe("Total energy has stayed within 0.02% of its first value, as it should: nothing adds or removes energy.");
  expect(driftWords(history("md", [{ total: -1000 }, { total: -900 }])))
    .toBe("Total energy has moved 10% from its first value. A correct run keeps it level: try a shorter time step.");
  expect(driftWords(history("mc", [{ potential: 1 }, { potential: 2 }]))).toBeNull();
});

it("describes the method, and says more only where the data shows it", () => {
  expect(seeing("md", emptyHistory)).toContain("Each ball is an atom");
  expect(seeing("scf", history("scf", [{ delta_e: 1 }, { delta_e: 1e-3 }]))).not.toContain("stopped changing");
  expect(seeing("scf", history("scf", [{ delta_e: 1 }, { delta_e: 1e-9 }]))).toContain("The energy has stopped changing.");
  expect(seeing("relax", history("relax", [{ max_force: 20 }, { max_force: 0.5 }]))).toContain("fallen from 20 to 0.5");
  expect(seeing("mc", emptyHistory)).toContain("random moves");
});

it("judges the drift only where totals were recorded, without a kinetic energy too", () => {
  expect(driftWords(history("md", [{ kinetic: 1 }, { total: -1 }]))).toBeNull();
  expect(driftWords(history("md", [{ total: -1 }, { total: -1 }]))).toContain("stayed within");
  expect(seeing("analyze", history("analyze", [{}]))).toBe("");
});
