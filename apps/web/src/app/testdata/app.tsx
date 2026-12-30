// Browser test helper: the real providers in front of the scripted HTTP server of tests/web.
/// <reference path="../../../../../tests/web/commands.d.ts" />
import type { ReactNode } from "react";
import { commands } from "vitest/browser";
import { capabilities, health, preferences } from "../../../../../tests/web/fixtures.ts";
import type { Routes } from "../../../../../tests/web/testServer.ts";
import { cleanup, render } from "../../../../../packages/ui/src/testdata/render.tsx";
import { AppProviders } from "../providers.tsx";

const servers: number[] = [];

export const baseRoutes = (): Routes => ({
  "GET /api/v1/health/live": [{ status: 200, json: health }],
  "GET /api/v1/preferences": [{ status: 200, json: preferences }],
  "GET /api/v1/capabilities": [{ status: 200, json: capabilities }],
});

export async function renderApp(el: ReactNode, routes: Routes = {}) {
  const server = await commands.startServer({ ...baseRoutes(), ...routes });
  servers.push(server.id);
  const view = render(<AppProviders baseUrl={server.url} heartbeatMs={100} onRefresh={() => {}}>{el}</AppProviders>);
  return {
    ...view,
    requests: () => commands.serverRequests(server.id),
    streams: () => commands.serverStreams(server.id),
    async stop() {
      servers.splice(servers.indexOf(server.id), 1);
      await commands.stopServer(server.id);
    },
  };
}

export async function cleanupApp(): Promise<void> {
  cleanup();
  for (const id of servers.splice(0)) await commands.stopServer(id);
}

export const sent = async (app: { requests(): Promise<{ method: string; path: string }[]> }, method: string, path: string) =>
  (await app.requests()).filter((r) => r.method === method && r.path === path);
