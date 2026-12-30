import { afterEach, expect, it } from "vitest";
import { page } from "vitest/browser";
import { createApi, createClientLog } from "@bstudio/web-client";
import { cleanupApp, renderApp } from "../../../app/testdata/app.tsx";
import { referenceActions, ReferencePage } from "./Reference.tsx";

afterEach(cleanupApp);

it("shows the page with the loaded capabilities", async () => {
  await renderApp(<ReferencePage navigate={() => {}} />);
  await expect.element(page.getByRole("button", { name: "Start tutorial" })).toBeVisible();
});

it("does not navigate when the server is not reachable", async () => {
  const log = createClientLog({ level: "info", now: () => 0 });
  const api = createApi({ baseUrl: "http://127.0.0.1:9", fetchImpl: (i, o) => fetch(i, o), log, onServerVersion: () => {} });
  const visited: string[] = [];
  const r = await referenceActions(api, (to) => visited.push(to)).startTutorial();
  expect(r.ok ? "ok" : r.error.code).toBe("network");
  expect(visited).toEqual([]);
});
