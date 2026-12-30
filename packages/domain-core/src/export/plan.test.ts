import { validateContract } from "@bstudio/contracts";
import { expect, it } from "vitest";
import { planExport } from "./plan.ts";
import type { ExportRun } from "./plan.ts";

const run = (change: Partial<ExportRun> = {}): ExportRun =>
  ({ attemptId: "a1", projectName: "p", validity: "accepted", artifacts: [], summary: {}, original: null, ...change });
const file = (name: string, bytes = 1, shape: number[] | null = null) => ({ name, bytes, shape });

function paths(runs: ExportRun[]) {
  const got = planExport(runs);
  if (!got.ok) throw new Error(got.error.message);
  return got.value.map((e) => e.path);
}

it("lists every file of a run", () => {
  expect(paths([run({
    artifacts: [file("thermo.bsar", 100, [2, 2]), file("manifest.json")], summary: { thermo_columns: ["step", "total"] },
    original: { bytes: 10, redistributable: true },
  })])).toEqual([
    "attempt-a1/config.json", "attempt-a1/thermo.bsar", "attempt-a1/manifest.json", "attempt-a1/thermo.csv",
    "attempt-a1/charts/thermo_total.svg", "attempt-a1/charts/thermo_total.json", "attempt-a1/report.md",
    "attempt-a1/input/original", "citations.txt", "checksums.sha256", "REPLAY.md",
  ]);
  expect(paths([run({ original: { bytes: 10, redistributable: false } })])).toContain("attempt-a1/input/original.sha256");
});

it("keeps hostile names inside the archive", () => {
  const got = paths([run({
    attemptId: "../../etc", projectName: "../../x", artifacts: [file("/abs"), file("..")],
  })]);
  for (const path of got) {
    expect(path.startsWith("/")).toBe(false);
    expect(path.split("/")).not.toContain("..");
  }
});

it("takes 10,000 entries and exactly 2 GiB, not one more", () => {
  // config, report and three root files besides the artifacts
  const many = (n: number) => [run({ artifacts: Array.from({ length: n }, (_, i) => file(`f${i}`)) })];
  expect(paths(many(9995))).toHaveLength(10000);
  expect(planExport(many(9996))).toMatchObject({ ok: false, error: { code: "payload_too_large" } });
  const big = (bytes: number) => planExport([run({ artifacts: [file("a.bin", bytes)] })]);
  expect(big(2 * 1024 ** 3).ok).toBe(true);
  expect(big(2 * 1024 ** 3 + 1)).toMatchObject({ ok: false, error: { code: "payload_too_large" } });
});

it("counts CSV text and charts towards the limit", () => {
  const withChart = (bytes: number) => planExport([run({
    artifacts: [file("thermo.bsar", bytes, [1, 2])], summary: { thermo_columns: ["step", "total"] },
  })]);
  const room = 2 * 1024 ** 3 - 2 * 25 - 1024 ** 2;
  expect(withChart(room).ok).toBe(true);
  expect(withChart(room + 1).ok).toBe(false);
});

it("refuses two artifacts that would become one file", () => {
  expect(planExport([run({ artifacts: [file("a b"), file("a_b")] })])).toMatchObject({
    ok: false, error: { code: "validation", message: "two files of the export would have the same name" },
  });
});

it("refuses an export of nothing, in the plan and in the request schema", () => {
  expect(planExport([])).toMatchObject({ ok: false, error: { code: "validation" } });
  expect(validateContract("export-request", { attemptIds: [] }).ok).toBe(false);
  expect(validateContract("export-request", { attemptIds: ["a1"] }).ok).toBe(true);
});
