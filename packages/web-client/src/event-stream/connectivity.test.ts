import { describe, expect, it } from "vitest";
import { canSubmit, type Connectivity, type ConnectivityEvent, reduceConnectivity } from "./connectivity.ts";

const events: ConnectivityEvent[] = [
  { type: "confirmed", at: 9 }, { type: "failed" }, { type: "offline" }, { type: "online" }, { type: "polling" },
];
const table: [Connectivity["status"], string[]][] = [
  ["live", ["live,9", "stale,1", "offline,1", "live,1", "polling,1"]],
  ["polling", ["live,9", "stale,1", "offline,1", "polling,1", "polling,1"]],
  ["stale", ["live,9", "stale,1", "offline,1", "stale,1", "stale,1"]],
  ["offline", ["live,9", "offline,1", "offline,1", "stale,1", "offline,1"]],
];

describe("connectivity", () => {
  it.each(table)("from %s", (status, expected) => {
    const got = events.map((e) => reduceConnectivity({ status, lastConfirmedAt: 1 }, e));
    expect(got.map((c) => `${c.status},${c.lastConfirmedAt}`)).toEqual(expected);
  });

  it("submits only while live or polling", () => {
    expect((["live", "polling", "stale", "offline"] as const).map((status) => canSubmit({ status, lastConfirmedAt: null })))
      .toEqual([true, true, false, false]);
  });
});
