import { expect, it } from "vitest";
import { createApi, createClientLog } from "@bstudio/web-client";
import { QueryClient } from "@tanstack/react-query";
import { startTestServer } from "../../../../../../tests/web/testServer.ts";
import { artifactListMd, projectDetail } from "../../../../../../tests/web/fixtures.ts";
import { projectQuery, runFilesQuery } from "./queries.ts";

it("reads one simulation and the files of one run", async () => {
  const server = await startTestServer({
    [`GET /api/v1/projects/${projectDetail.id}`]: [{ status: 200, json: projectDetail }],
    "GET /api/v1/attempts/a1/artifacts": [{ status: 200, json: artifactListMd }],
  });
  try {
    const api = createApi({ baseUrl: server.url, fetchImpl: fetch, log: createClientLog({ level: "info", now: () => 0 }), onServerVersion: () => {} });
    const queries = new QueryClient();
    expect(await queries.fetchQuery(projectQuery(api, projectDetail.id))).toEqual(projectDetail);
    expect(await queries.fetchQuery(runFilesQuery(api, { id: "a1", edition: "materials" }))).toEqual(artifactListMd);
  } finally {
    await server.close();
  }
});
