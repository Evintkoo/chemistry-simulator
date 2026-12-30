/// <reference lib="deno.ns" />
import { sha256Hex } from "@bstudio/domain-core/base";
import type { Sql } from "./db.ts";
import type { Log } from "./log.ts";

type Migration = { version: number; name: string; text: string; sha256: string };

async function readMigrations(dir: string): Promise<Migration[]> {
  const found: Migration[] = [];
  for await (const entry of Deno.readDir(dir)) {
    const match = /^([0-9]{4})_.+\.sql$/.exec(entry.name);
    if (match === null) continue;
    const text = await Deno.readTextFile(`${dir}/${entry.name}`);
    found.push({ version: Number(match[1]), name: entry.name, text, sha256: await sha256Hex(text) });
  }
  return found.sort((a, b) => a.version - b.version);
}

export async function migrate(sql: Sql, dir: string, log?: Log): Promise<number> {
  const files = await readMigrations(dir);
  return await sql.begin(async (tx) => {
    await tx`select pg_advisory_xact_lock(42001, 4)`;
    await tx`create schema if not exists app`;
    await tx`create table if not exists app.schema_migrations (version int primary key, name text not null, sha256 text not null, applied_at timestamptz not null default clock_timestamp())`;
    const done = await tx<{ version: number; sha256: string }[]>`select version, sha256 from app.schema_migrations`;
    const applied = new Map(done.map((r) => [r.version, r.sha256]));
    let count = 0;
    for (const m of files) {
      const before = applied.get(m.version);
      if (before !== undefined) {
        if (before !== m.sha256) throw new Error(`applied migration ${m.name} has changed`);
        continue;
      }
      const started = performance.now();
      await tx.unsafe(m.text);
      await tx`insert into app.schema_migrations (version, name, sha256) values (${m.version}, ${m.name}, ${m.sha256})`;
      log?.({ event: "migration_applied", version: String(m.version), duration_ms: Math.round(performance.now() - started) });
      count++;
    }
    return count;
  }) as number;
}

/** True when every migration file of `dir` is recorded with the same digest. */
export async function migrationsPresent(sql: Sql, dir: string): Promise<boolean> {
  const files = await readMigrations(dir);
  const [{ exists }] = await sql<{ exists: boolean }[]>`select to_regclass('app.schema_migrations') is not null as exists`;
  if (!exists) return false;
  const done = await sql<{ version: number; sha256: string }[]>`select version, sha256 from app.schema_migrations`;
  const applied = new Map(done.map((r) => [r.version, r.sha256]));
  return files.every((m) => applied.get(m.version) === m.sha256);
}
