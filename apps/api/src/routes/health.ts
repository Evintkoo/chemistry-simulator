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
      const [row] = await sql<{ engine: boolean; integrity_errors: number }[]>`
        select exists (select 1 from pg_locks where locktype = 'advisory' and classid = 42001 and objid = 1 and objsubid = 2 and granted and database = (select oid from pg_database where datname = current_database())) as engine,
          (select count(*)::int from app.artifacts where corrupt_at is not null) as integrity_errors`;
      engine = row.engine;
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
  const live = (c: Ctx) =>
    c.json({ status: "ok", checks: {}, diskFreeBytes: 0, integrityErrors: 0 } satisfies HealthResponse);
  const readiness = async (c: Ctx) => {
    const body = await ready(deps);
    return c.json(body, body.status === "ok" ? 200 : 503);
  };
  // Also without the prefix: the container healthcheck asks for /health/ready.
  for (const prefix of [API_PREFIX, ""]) {
    app.get(`${prefix}/health/live`, live);
    app.get(`${prefix}/health/ready`, readiness);
  }
};
