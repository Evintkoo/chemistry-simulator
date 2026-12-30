// A real server with the given routes, against the test file's database.
import { createApp, type Deps, type Mount } from "../../../apps/api/src/app.ts";
import { client } from "./client.ts";
import type { World } from "./world.ts";

export function startApi(world: World, mounts: readonly Mount[], overrides: Partial<Deps> = {}) {
  let handler: (request: Request) => Response | Promise<Response> = () => new Response(null, { status: 503 });
  const server = Deno.serve({ hostname: "127.0.0.1", port: 0, onListen: () => {} }, (r) => handler(r));
  const port = server.addr.port;
  const deps: Deps = { sql: world.sql, config: { ...world.config, port }, log: world.log, ...overrides };
  handler = createApp(deps, mounts).fetch;
  return { port, request: client(port), stop: () => server.shutdown() };
}

export type Api = ReturnType<typeof startApi>;
