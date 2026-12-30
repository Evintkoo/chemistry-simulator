/// <reference lib="deno.ns" />
// The `app` process: migrate, load the reference rows, serve the API and the web app.
import { fingerprint } from "@bstudio/domain-core/base";
import { connect, loadConfig, makeLog, migrate } from "@bstudio/server-kit";
import { createApp } from "./app.ts";
import { capabilityRoutes, loadReferences } from "./capabilities.ts";
import { artifacts } from "./routes/artifacts.ts";
import { diagnostics } from "./routes/diagnostics.ts";
import { drafts } from "./routes/drafts.ts";
import { events } from "./routes/events.ts";
import { exports } from "./routes/exports.ts";
import { health } from "./routes/health.ts";
import { jobs } from "./routes/jobs.ts";
import { live } from "./routes/live.ts";
import { preferences } from "./routes/preferences.ts";
import { projects } from "./routes/projects.ts";
import { recipes } from "./routes/recipes.ts";
import { structures } from "./routes/structures.ts";
import { studies } from "./routes/studies.ts";

const MIGRATIONS = new URL("../../../database/migrations", import.meta.url).pathname;

const loaded = loadConfig(Deno.env.toObject());
if (!loaded.ok) {
  console.error(loaded.error.message);
  Deno.exit(1);
}
const config = loaded.value;
const log = makeLog({ service: "app", version: config.appVersion, level: config.logLevel });
const sql = connect(config.databaseUrl);

try {
  await migrate(sql, MIGRATIONS, log);
  await loadReferences(sql, config.referencesFile);
} catch (e) {
  // Never the raw text: a database error can quote data.
  log({ event: "internal_error", fingerprint: await fingerprint(String((e as Error).message)) });
  Deno.exit(1);
}

const shutdown = new AbortController();
const app = createApp({ sql, config, log, shutdown: shutdown.signal }, [
  health,
  capabilityRoutes,
  preferences,
  diagnostics,
  projects,
  drafts,
  structures,
  recipes,
  jobs,
  events,
  live,
  artifacts,
  studies,
  exports,
]);
const server = Deno.serve({ ...config.listen, onListen: () => {} }, app.fetch);

// Returning from here lets a coverage run write its data.
Deno.addSignalListener("SIGTERM", async () => {
  shutdown.abort();
  await server.shutdown();
  await sql.end({ timeout: 5 });
  Deno.exit(0);
});
