import { describe, expect, it } from "vitest";
import type { ResultManifest, StudyResponse } from "@bstudio/contracts";
import { buildChartOption } from "../../../../../../packages/ui-science/src/plot/chartOption.ts";
import { attemptSucceeded } from "../../../../../../tests/web/fixtures.ts";
import { frozen } from "../../../app/testModules.ts";
import { canScan, parseDistances, scanSeries } from "./scan.ts";

const point = (index: number, distanceBohr: number, state: "succeeded" | "failed" | "nonconverged") => ({
  index, label: { distanceBohr }, jobId: `j${index}`,
  attempt: { ...attemptSucceeded, id: `a${index}`, state, validity: state === "succeeded" ? ("accepted" as const) : ("partial" as const) },
});
const study = (points: ReturnType<typeof point>[]): StudyResponse =>
  frozen({ id: "s", projectId: "p", kind: "bond_scan", createdAt: "", points });
const energies = (values: (number | null)[]) => new Map(values.map((value, i) =>
  [`a${i}`, (value === null ? {} : { e_total: { value, units: "hartree" } }) as ResultManifest["summary"]]));

describe("parseDistances", () => {
  it("converts angstrom to bohr and keeps bohr", () => {
    expect(parseDistances("0.5, 0.6", "angstrom")).toEqual({ ok: true, value: [0.5 / 0.529177210903, 0.6 / 0.529177210903] });
    expect(parseDistances("0.5,1.4", "bohr")).toEqual({ ok: true, value: [0.5, 1.4] });
  });

  it.each(["", "0.1", "0.05", "1 1", "x", "1e999"])("rejects %j", (raw) => {
    expect(parseDistances(raw, "bohr")).toMatchObject({ ok: false, error: [{ path: "/distancesBohr" }] });
  });

  it("takes 64 values and not 65", () => {
    const list = (n: number) => Array.from({ length: n }, (_, i) => i + 1).join(",");
    expect(parseDistances(list(64), "bohr").ok).toBe(true);
    expect(parseDistances(list(65), "bohr").ok).toBe(false);
  });
});

it("scans two hydrogen nuclei only", () => {
  expect([[1, 1], [8, 1, 1], [2, 1], [1]].map(canScan)).toEqual([true, false, false, false]);
});

describe("scanSeries", () => {
  const four = study([point(0, 1, "succeeded"), point(1, 2, "failed"), point(2, 3, "succeeded"), point(3, 4, "succeeded")]);
  const summaries = energies([-1.0, null, -1.2, -1.1]);

  it("keeps a failed point as a gap and counts it", () => {
    const { table, excluded } = scanSeries(four, summaries, "none");
    expect(table.x).toMatchObject({ unit: "bohr", values: [1, 2, 3, 4] });
    expect(table.y[0]).toMatchObject({ label: "E_total", unit: "hartree", values: [-1.0, null, -1.2, -1.1] });
    expect(excluded).toBe(1);
  });

  it("is relative to the lowest point by name", () => {
    const [y] = scanSeries(four, summaries, "minimum").table.y;
    expect(y!.label).toBe("E - E(point 3)");
    const expected = [0.2, null, 0, 0.1];
    expected.forEach((v, i) => (v === null ? expect(y!.values[i]).toBeNull() : expect(y!.values[i]).toBeCloseTo(v, 12)));
  });

  it("has no reference point when nothing succeeded", () => {
    const failed = study([point(0, 1, "failed"), point(1, 2, "failed")]);
    const { table, excluded } = scanSeries(failed, energies([null, null]), "minimum");
    expect(table.y[0]).toMatchObject({ label: "no reference point", values: [null, null] });
    expect(excluded).toBe(2);
  });

  it("sorts by distance with the energies aligned", () => {
    const unsorted = study([point(0, 3, "succeeded"), point(1, 1, "succeeded"), point(2, 2, "succeeded")]);
    const { table } = scanSeries(unsorted, energies([-3, -1, -2]), "none");
    expect(table.x.values).toEqual([1, 2, 3]);
    expect(table.y[0]!.values).toEqual([-1, -2, -3]);
  });

  it("does not draw through a point that is not accepted", () => {
    const some = study([point(0, 1, "succeeded"), point(1, 2, "nonconverged"), point(2, 3, "succeeded")]);
    const { table, excluded } = scanSeries(some, energies([-1, -9, -1]), "none");
    expect([table.x.values[1], table.y[0]!.values[1], excluded]).toEqual([2, null, 1]);
    const option = buildChartOption(table, { theme: "light", edition: "quantum", hidden: new Set() });
    expect(option.series[0]!.data[1]).toEqual([2, null]);
    expect(option.series[0]!.connectNulls).not.toBe(true);
  });
});

it("has no energy where the summary lists something else under that name", () => {
  const p = point(0, 1.4, "succeeded");
  const { table } = scanSeries(study([p]), new Map([[p.attempt.id, { e_total: ["x"] } as unknown as ResultManifest["summary"]]]), "minimum");
  expect(table.y[0]!.values).toEqual([null]);
});
