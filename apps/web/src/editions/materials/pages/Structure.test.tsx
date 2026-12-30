import { afterEach, expect, it } from "vitest";
import { page } from "vitest/browser";
import { createApi, createClientLog } from "@bstudio/web-client";
import { cleanupApp, renderApp } from "../../../app/testdata/app.tsx";
import { lattice } from "../ui/testdata/lattice.ts";
import { importOptions, Structure, structureActions } from "./Structure.tsx";

afterEach(cleanupApp);

const dead = createApi({
  baseUrl: "http://127.0.0.1:1", fetchImpl: (i, o) => fetch(i, o), log: createClientLog({ level: "info", now: () => 0 }),
  onServerVersion: () => {}, sleep: async () => {},
});

it("sends a cell only when all three edges are given", () => {
  expect(importOptions("a.xyz", ["", "", ""])).toEqual({ options: { format: "xyz", units: "lj_reduced" } });
  expect(importOptions("a.EXTXYZ", ["5", "6", "7"])).toEqual({ options: { format: "extxyz", units: "lj_reduced", cell: [5, 6, 7] } });
  expect(importOptions("a.xyz", ["5", "", "7"])).toHaveProperty("error");
});

it("reports a dead server from every action", async () => {
  const actions = structureActions(dead);
  const options = { format: "xyz" as const, units: "lj_reduced" as const };
  for (const reply of [
    await actions.preview("p", new Blob(["x"]), options),
    await actions.commit("p", lattice(), null),
    await actions.commitImport("p", "i", options, null),
  ]) {
    expect(reply.ok ? "ok" : reply.error.code).toBe("network");
  }
});

it("shows the error state and no structure when the project cannot be read", async () => {
  const problem = { type: "about:blank", title: "t", status: 503, code: "unavailable", detail: "d", traceId: "tr", recoverable: true, issues: [] };
  await renderApp(<Structure projectId="p" />, { "GET /api/v1/projects/p": [{ status: 503, json: problem }] });
  await expect.element(page.getByRole("alert")).toBeVisible();
  expect(document.querySelector("[data-testid=atom-count]")).toBeNull();
});
