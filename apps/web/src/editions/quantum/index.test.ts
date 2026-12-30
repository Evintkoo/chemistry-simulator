import { expect, it } from "vitest";
import type { AttemptSnapshot } from "@bstudio/contracts";
import { createApi, createClientLog } from "@bstudio/web-client";
import { buildRegistry, type LiveRun } from "../../app/editionRegistry.ts";
import quantum, { h2Starter } from "./index.ts";

const live: LiveRun = { series: [], warnings: [], connectivity: { status: "live", lastConfirmedAt: null } };
const ids = (action: string) => quantum.views({ action } as AttemptSnapshot, live).map((v) => v.id);

it("is accepted by the registry", () => {
  expect(buildRegistry({ "../editions/quantum/index.ts": { default: quantum } }).get("quantum")).toBe(quantum);
  expect(quantum.starters).toEqual([h2Starter]);
  expect(quantum.navItems()).toEqual([{ label: "Reference", to: "/quantum/reference" }]);
});

it("offers views by action", () => {
  expect(ids("scf")).toEqual(["scf", "energy", "fields", "scan"]);
  expect(ids("field")).toEqual(["fields"]);
  expect(ids("md")).toEqual([]);
});

it("keeps only valid URL parameters", () => {
  expect(quantum.parseRunExtras({ iso: "-1", axis: "3", slice: "2" })).toEqual({ slice: 2 });
  const field = "0190b3f2-0000-7000-8000-000000000001";
  expect(quantum.parseRunExtras({ field, iso: 0.02, axis: 2, orbital: "0", slice: -1, junk: 1 })).toEqual({ field, iso: 0.02, axis: 2, orbital: 0 });
  expect(quantum.parseRunExtras({ field: "x", iso: "", slice: 1.5 })).toEqual({});
  expect(quantum.parseCompareExtras({ a: 1 })).toEqual({});
});

it("reports a network error when the server is not there", async () => {
  const api = createApi({
    baseUrl: "http://127.0.0.1:1",
    fetchImpl: (input, init) => fetch(input, init),
    log: createClientLog({ level: "info", now: () => 0 }),
    onServerVersion() {},
  });
  const reply = await h2Starter.start(api);
  expect(reply.ok ? "ok" : reply.error.code).toBe("network");
});
