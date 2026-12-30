import { expect, it } from "vitest";
import { QueryClient } from "@tanstack/react-query";
import { createApi, createClientLog } from "@bstudio/web-client";
import { jobsQuery } from "./queries.ts";

const dead = createApi({
  baseUrl: "http://127.0.0.1:1", fetchImpl: fetch, log: createClientLog({ level: "info", now: () => 0 }),
  onServerVersion: () => {}, sleep: async () => {},
});

it("refetches every 5 s and rejects with the ApiError", async () => {
  const query = jobsQuery(dead, {});
  expect(query.refetchInterval).toBe(5000);
  await expect(new QueryClient().fetchQuery({ ...query, retry: false })).rejects.toMatchObject({ code: "network" });
});
