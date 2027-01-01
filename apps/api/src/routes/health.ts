import { API_PREFIX, type HealthResponse } from "@bstudio/contracts";
import { makeStoreDir, migrationsPresent } from "@bstudio/server-kit";
import type { Ctx, Deps, Mount } from "../app.ts";
import { diskFreeBytes } from "../capabilities.ts";

export const DISK_FLOOR_BYTES = 2 * 1024 ** 3;
const MIGRATIONS = new URL("../../../../database/migrations", import.meta.url).pathname;

const passes = async (probe: () => Promise<unknown>): Promise<boolean> => {
  try {
    return await probe() !== false;
  } catch {
    return false;
  }
};

/** The scheduler holds lock (42001, 1) of this database for as long as it runs and is connected. */
async function schedulerThere(sql: Deps["sql"]): Promise<boolean> {
  const [row] = await sql<{ engine: boolean }[]>`
    select exists (select 1 from pg_locks where locktype = 'advisory' and classid = 42001 and objid = 1 and objsubid = 2 and granted and database = (select oid from pg_database where datname = current_database())) as engine`;
  return row.engine;
}

async function ready(deps: Deps): Promise<HealthResponse> {
  const { sql, config } = deps;
  const database = await passes(() => sql`select 1`);
  const migrations = database && await passes(() => migrationsPresent(sql, deps.migrationsDir ?? MIGRATIONS));
  const store = await passes(async () => {
    // health/, not tmp/, which the sweep empties.
    await makeStoreDir(`${config.dataDir}/health`);
    const file = `${config.dataDir}/health/${crypto.randomUUID()}`;
    await Deno.writeTextFile(file, "ok", { createNew: true });
    await Deno.remove(file);
  });
  let diskFree = 0;
  await passes(async () => diskFree = await diskFreeBytes(config.dataDir));
  let engine = false;
  let integrityErrors = 0;
  if (database) {
    await passes(async () => {
      engine = await schedulerThere(sql);
      const [row] = await sql<{ integrity_errors: number }[]>`
        select count(*)::int as integrity_errors from app.artifacts where corrupt_at is not null`;
      integrityErrors = row.integrity_errors;
    });
  }
  return {
    status: database && migrations && store ? "ok" : "unavailable",
    checks: { database, migrations, store, engine, disk: diskFree >= DISK_FLOOR_BYTES },
    diskFreeBytes: diskFree,
    integrityErrors,
  };
}

export const health: Mount = (app, deps) => {
  const alive = (c: Ctx, checks: Record<string, boolean> = {}) =>
    c.json({ status: "ok", checks, diskFreeBytes: 0, integrityErrors: 0 } satisfies HealthResponse);
  // The page's heartbeat. The app is alive whatever the database does; with it silent, the engine is unknown.
  const beat = async (c: Ctx) =>
    alive(c, await schedulerThere(deps.sql).then((engine) => ({ engine }), () => ({})));
  const readiness = async (c: Ctx) => {
    const body = await ready(deps);
    return c.json(body, body.status === "ok" ? 200 : 503);
  };
  // Also without the prefix: the container healthcheck asks for /health/ready.
  app.get(`${API_PREFIX}/health/live`, beat);
  app.get("/health/live", (c) => alive(c));
  for (const prefix of [API_PREFIX, ""]) {
    app.get(`${prefix}/health/ready`, readiness);
  }
};
