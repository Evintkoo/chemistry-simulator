import { expect, it } from "vitest";
import { createApi, createClientLog } from "@bstudio/web-client";
import { artifactsQuery, attemptQuery } from "./queries.ts";

const api = createApi({ baseUrl: "http://127.0.0.1:1", fetchImpl: fetch, log: createClientLog({ level: "info", now: () => 0 }), onServerVersion: () => {} });

it("keys artifacts by attempt state and never caches the first snapshot", () => {
  expect(artifactsQuery(api, "a", "running").queryKey).not.toEqual(artifactsQuery(api, "a", "succeeded").queryKey);
  expect(attemptQuery(api, "a").gcTime).toBe(0);
});
