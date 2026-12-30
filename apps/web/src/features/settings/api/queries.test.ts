import { expect, it } from "vitest";
import { QueryClient } from "@tanstack/react-query";
import { createApi, createClientLog } from "@bstudio/web-client";
import { capabilitiesQuery, preferencesQuery } from "./queries.ts";

const api = createApi({
  baseUrl: "http://127.0.0.1:1", fetchImpl: fetch, log: createClientLog({ level: "info", now: () => 0 }),
  onServerVersion: () => {}, sleep: async () => {},
});

it("reject with the ApiError when the server is gone", async () => {
  const queries = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  await expect(queries.fetchQuery(preferencesQuery(api))).rejects.toMatchObject({ code: "network" });
  await expect(queries.fetchQuery(capabilitiesQuery(api))).rejects.toMatchObject({ code: "network" });
});
