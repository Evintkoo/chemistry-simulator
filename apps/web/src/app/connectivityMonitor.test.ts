import { expect, it } from "vitest";
import type { Connectivity } from "@bstudio/web-client";
import { monitorStep } from "./connectivityMonitor.ts";

const start: Connectivity = { status: "stale", lastConfirmedAt: null };

it("goes stale 20 s after the last ok", () => {
  const live = monitorStep(start, { type: "ok", at: 0 });
  expect(live).toEqual({ status: "live", lastConfirmedAt: 0 });
  expect(monitorStep(live, { type: "tick", at: 19999 }).status).toBe("live");
  expect(monitorStep(live, { type: "tick", at: 20000 })).toEqual({ status: "stale", lastConfirmedAt: 0 });
});

it("keeps the time through failure, offline and online", () => {
  const failed = monitorStep({ status: "live", lastConfirmedAt: 7 }, { type: "fail", at: 8 });
  expect(failed).toEqual({ status: "stale", lastConfirmedAt: 7 });
  const off = monitorStep(failed, { type: "offline", at: 9 });
  expect(off).toEqual({ status: "offline", lastConfirmedAt: 7 });
  expect(monitorStep(off, { type: "online", at: 10 })).toEqual({ status: "stale", lastConfirmedAt: 7 });
});
