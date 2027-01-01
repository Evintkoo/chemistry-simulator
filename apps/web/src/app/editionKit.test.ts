import { describe, expect, it } from "vitest";
import type { CapabilitiesResponse } from "@bstudio/contracts";
import type { Connectivity } from "@bstudio/web-client";
import { figureName, gateAction, gateIssues } from "./editionKit.ts";

const caps = (status: "pass" | "fail") => ({
  editions: [{ edition: "materials", actions: ["md"], workerDigest: "sha256:a" }],
  references: [{ engineDigest: "sha256:a", status }],
}) as unknown as CapabilitiesResponse;
const net = (status: Connectivity["status"]): Connectivity => ({ status, lastConfirmedAt: 0 });

describe("gateAction", () => {
  it("allows a supported action on a live or polling connection", () => {
    expect(gateAction(caps("pass"), "materials", "md", net("live"))).toEqual({ enabled: true });
    expect(gateAction(caps("pass"), "materials", "md", net("polling"))).toEqual({ enabled: true });
  });

  it("states why not", () => {
    expect(gateAction(caps("pass"), "materials", "mc", net("live"))).toEqual({ enabled: false, reason: "Not supported by this worker" });
    expect(gateAction(caps("fail"), "materials", "md", net("live"))).toEqual({ enabled: false, reason: "Reference check failed for this worker" });
    expect(gateAction(caps("pass"), "materials", "md", net("stale"))).toEqual({ enabled: false, reason: "Server not reachable" });
    expect(gateAction(caps("pass"), "materials", "md", net("offline")).enabled).toBe(false);
  });
});

it("returns the issues of a failed result", () => {
  const issues = [{ path: "/a", code: "c", message: "m" }];
  expect(gateIssues({ ok: false, error: { code: "validation", message: "m", issues } })).toBe(issues);
  expect(gateIssues({ ok: true, value: 1 })).toEqual([]);
});

it("names a figure", () => {
  expect(figureName("a1", "rdf", "png")).toBe("a1-rdf.png");
});

it("reports no issues for a refusal that names none", () => {
  expect(gateIssues({ ok: false, error: { code: "x", message: "m" } as never })).toEqual([]);
});
