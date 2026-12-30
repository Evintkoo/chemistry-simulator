import { describe, expect, it } from "vitest";
import { gateRows, type Result } from "./gateRows.ts";

const meta = { commit: "c", digest: "sha256:d", arch: "arm64" as const };
const GATES = ["Q-A17", "Q-A18", "Q-A19", "Q-A20", "Q-S03", "Q-S05", "Q-S06", "Q-S07", "Q-S08", "Q-S17"];
const all: Result[] = GATES.map((gate) => ({ title: `T-Q-D00 T-${gate} scenario`, status: "passed", observed: { [gate]: 1 } }));
const status = (results: Result[], gate: string) => gateRows(results, meta).find((r) => r.gate === gate)!.status;

describe("gateRows", () => {
  it("writes ten passing rows with what was observed", () => {
    const rows = gateRows(all, meta);
    expect(rows.map((r) => [r.gate, r.status])).toEqual(GATES.map((gate) => [gate, "pass"]));
    expect(rows[0]).toMatchObject({ observed: { "Q-A17": 1 }, commit: "c", workerDigests: { bqchem: "sha256:d" }, arch: "arm64" });
  });

  it("fails a gate whose test is missing (F8)", () => {
    expect(status(all.slice(1), "Q-A17")).toBe("fail");
    expect(status(all.slice(1), "Q-A18")).toBe("pass");
  });

  it.each(["skipped", "failed", "timedOut", "interrupted"] as const)("fails a gate with a %s test", (bad) => {
    expect(status([...all, { title: "T-Q-S05 other", status: bad, observed: {} }], "Q-S05")).toBe("fail");
  });
});
