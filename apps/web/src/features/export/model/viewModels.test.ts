import { expect, it } from "vitest";
import type { ExportResponse } from "@bstudio/contracts";
import { exportPollMs, exportView } from "./viewModels.ts";

const reply = (state: ExportResponse["state"]) => ({ id: "e", state, sha256: "abc", bytes: 1, expiresAt: null, errorCode: null });

it("shows the link and digest only when succeeded", () => {
  expect(exportView(null, "/d")).toEqual({ status: "idle", sha256: null, href: null });
  expect(exportView(reply("succeeded"), "/d")).toEqual({ status: "succeeded", sha256: "abc", href: "/d" });
  for (const state of ["queued", "running", "failed", "expired"] as const) {
    expect(exportView(reply(state), "/d")).toEqual({ status: state, sha256: null, href: null });
  }
});

it("polls while queued or running", () => {
  expect((["idle", "queued", "running", "succeeded", "failed"] as const).map(exportPollMs)).toEqual([false, 1000, 1000, false, false]);
});
