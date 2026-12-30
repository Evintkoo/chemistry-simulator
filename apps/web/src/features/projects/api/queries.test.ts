import { expect, it } from "vitest";
import { createApi, createClientLog } from "@bstudio/web-client";
import { startTestServer } from "../../../../../../tests/web/testServer.ts";
import { projectList } from "../../../../../../tests/web/fixtures.ts";
import { projectsQuery } from "./queries.ts";
import { QueryClient } from "@tanstack/react-query";

it("sends only the filters that are set", async () => {
  const server = await startTestServer({ "GET /api/v1/projects": [{ status: 200, json: projectList }] });
  try {
    const api = createApi({ baseUrl: server.url, fetchImpl: fetch, log: createClientLog({ level: "info", now: () => 0 }), onServerVersion: () => {} });
    const queries = new QueryClient();
    await queries.fetchQuery(projectsQuery(api, { q: "", archived: false, deleted: false }));
    await queries.fetchQuery(projectsQuery(api, { q: "lj", archived: false, deleted: true, cursor: "c" }));
    expect(server.requests.map((r) => r.query)).toEqual([{}, { q: "lj", deleted: "true", cursor: "c" }]);
  } finally {
    await server.close();
  }
});
