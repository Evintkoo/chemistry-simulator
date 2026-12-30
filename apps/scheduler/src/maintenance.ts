// At start and hourly: purge due projects, expire exports, then delete the files nothing refers to.
import { expireExports, type ExportDeps } from "./exporter.ts";
import { cleanLive } from "./live.ts";
import { purgeOne } from "./purge.ts";
import { sweep } from "./sweep.ts";

export async function runOnce(deps: ExportDeps): Promise<void> {
  while (await purgeOne(deps.sql, deps.log));
  await expireExports(deps.sql);
  await sweep(deps.sql, deps.config.dataDir, new Date(), deps.log);
  await cleanLive(deps.sql, deps.config.dataDir);
}
