import { describe, expect, it } from "vitest";
import type { AttemptSnapshot, AttemptState, ResultManifest } from "@bstudio/contracts";
import type { Connectivity, MetricsSample, StreamView } from "@bstudio/web-client";
import { frozen } from "../../../app/testModules.ts";
import { seriesToTable, toMetricRows, toMonitorProps } from "./viewModels.ts";

const snapshot = (o: Partial<AttemptSnapshot>) =>
  ({ edition: "materials", action: "md", state: "running", validity: null, phase: null, progress: null, ...o }) as AttemptSnapshot;
const manifest = { summary: { e_pot: { value: -5.5, units: "epsilon" }, thermo_columns: ["a"], trace_columns: ["b"] } } as unknown as ResultManifest;
const view = (o: Partial<AttemptSnapshot>, connectivity: Connectivity["status"] = "live"): StreamView =>
  frozen({ snapshot: snapshot(o), series: [], warnings: [], connectivity: { status: connectivity, lastConfirmedAt: 0 } });

describe("toMetricRows", () => {
  it("takes values from the summary and labels their status", () => {
    expect(toMetricRows(snapshot({ state: "nonconverged", validity: "partial" }), manifest))
      .toEqual([{ label: "e_pot", value: -5.5, unit: "ε", status: "nonconverged" }]);
    expect(toMetricRows(snapshot({ state: "succeeded", validity: "partial" }), manifest)[0]?.status).toBe("partial");
    expect(toMetricRows(snapshot({ state: "succeeded", validity: "accepted" }), manifest)[0]?.status).toBe("accepted");
    expect(toMetricRows(snapshot({ state: "failed" }), manifest)[0]?.status).toBe("unavailable");
    expect(toMetricRows(snapshot({}), null)).toEqual([]);
  });
});

it("turns gaps and missing keys into nulls", () => {
  const table = seriesToTable(frozen<MetricsSample[]>([
    { seq: 1, step: 10, values: { e: -1, k: 2 } }, { seq: 2, gap: true as const }, { seq: 3, step: 30, values: { e: -3 } },
  ]));
  expect(table.x.values).toEqual([10, null, 30]);
  expect(table.y.map((c) => [c.id, c.values])).toEqual([["e", [-1, null, -3]], ["k", [2, null, null]]]);
});

describe("toMonitorProps", () => {
  it("gives progress as a fraction only when the total is known", () => {
    expect(toMonitorProps(view({ progress: { step: 25, total: 100 } })).progress).toBe(0.25);
    expect(toMonitorProps(view({ progress: { step: 25, total: null } })).progress).toBeNull();
  });

  it.each<[AttemptState, boolean, boolean, boolean]>([
    ["queued", true, false, false], ["running", true, false, false], ["cancelling", false, false, false],
    ["succeeded", false, false, false], ["cancelled", false, true, true],
  ])("%s", (state, canCancel, canRetry, canResume) => {
    expect(toMonitorProps(view({ state }))).toMatchObject({ canCancel, canRetry, canResume, denyReason: null });
  });

  it("denies everything when stale", () => {
    expect(toMonitorProps(view({ state: "cancelled" }, "stale")))
      .toMatchObject({ canCancel: false, canRetry: false, canResume: false, denyReason: "Server not reachable" });
  });
});

it("names the live metrics in words", () => {
  const series = [{ seq: 1, step: 10, values: { energy_total: -1, energy_potential: -2, temperature: 0.5 } }];
  const props = toMonitorProps(frozen({ ...view({}), series }));
  expect(props.lastMetrics.map((m) => m.label)).toEqual(["Total energy", "Potential energy", "Temperature"]);
});

it("says in the events that updates were missed", () => {
  const got = toMonitorProps({ ...view({}), series: [{ seq: 1, gap: true }] } as never);
  expect(got.events).toEqual([{ seq: 1, text: "Updates were missed" }]);
});
