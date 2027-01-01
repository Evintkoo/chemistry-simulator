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
  // The contract sample has the engine down; a page test starts with everything running.
  "GET /api/v1/health/live": [{ status: 200, json: { ...health, checks: { ...health.checks, engine: true } } }],
  "GET /api/v1/preferences": [{ status: 200, json: preferences }],
  "GET /api/v1/capabilities": [{ status: 200, json: capabilities }],
});

/** A scripted artifact: every read of it is answered with the rows it asks for. */
export function rowsRoute(
  artifact: { id: string; dtype: string | null; shape: readonly number[] | null },
  values: Float64Array | Int32Array | Uint32Array,
): Routes {
  return { [`GET /api/v1/artifacts/${artifact.id}/data`]: [{
    status: 200, headers: { "X-Bsim-Dtype": artifact.dtype! },
    bytes: Array.from(new Uint8Array(values.buffer, values.byteOffset, values.byteLength)),
    rowBytes: values.byteLength / artifact.shape![0]!,
  }] };
}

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
