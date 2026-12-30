/** Browser commands that run the test server in Node for tests running in Chromium. */
import { defineBrowserCommand } from "@vitest/browser-playwright";
import { startTestServer, type RecordedRequest, type Routes, type TestServer } from "./testServer.ts";

const servers = new Map<number, TestServer>();
let nextId = 0;

function get(id: number): TestServer {
  const server = servers.get(id);
  if (server === undefined) throw new Error(`no test server ${id}`);
  return server;
}

export const serverCommands = {
  startServer: defineBrowserCommand(async (_context, routes: Routes) => {
    const server = await startTestServer(routes);
    nextId += 1;
    servers.set(nextId, server);
    return { id: nextId, url: server.url };
  }),
  serverRequests: defineBrowserCommand((_context, id: number): RecordedRequest[] => get(id).requests),
  serverStreams: defineBrowserCommand((_context, id: number) => get(id).openStreams()),
  stopServer: defineBrowserCommand(async (_context, id: number) => {
    const server = get(id);
    servers.delete(id);
    await server.close();
  }),
};
