// The only deleter of stored objects. It runs alone on the file store (exclusive lock 42001, 3).
import type { Log, Sql } from "@bstudio/server-kit";

const IMPORT_AGE_MS = 24 * 60 * 60 * 1000;

type Removed = { count: number; bytes: number };

/** Removes what `remove` names under `dir`; a file or folder that is gone already is no error. */
export async function prune(
  dir: string,
  remove: (name: string, info: Deno.FileInfo) => boolean,
  removed: Removed,
): Promise<void> {
  try {
    for await (const entry of Deno.readDir(dir)) {
      const path = `${dir}/${entry.name}`;
      if (entry.isDirectory) {
        await prune(path, remove, removed);
        continue;
      }
      try {
        const info = await Deno.lstat(path);
        if (!remove(entry.name, info)) continue;
        await Deno.remove(path);
        removed.count++;
        removed.bytes += info.size;
      } catch (e) {
        if (!(e instanceof Deno.errors.NotFound)) throw e; // the API removes its own temporary files
      }
    }
  } catch (e) {
    if (!(e instanceof Deno.errors.NotFound)) throw e;
  }
}

/** Returns how many files went; 0 also when a writer holds the store and the round is skipped. */
export async function sweep(sql: Sql, dataDir: string, now: Date, log?: Log): Promise<number> {
  const removed: Removed = { count: 0, bytes: 0 };
  await sql.begin(async (tx) => {
    const [{ held }] = await tx<{ held: boolean }[]>`select pg_try_advisory_xact_lock(42001, 3) as held`;
    if (!held) return;
    const rows = await tx<{ sha256: string }[]>`
      select sha256 from app.artifacts union select original_sha256 from app.structure_revisions where original_sha256 is not null union select sha256 from app.exports where sha256 is not null`;
    const referenced = new Set(rows.map((r) => r.sha256));
    await prune(`${dataDir}/objects`, (name) => !referenced.has(name), removed);
    await prune(`${dataDir}/tmp`, () => true, removed);
    await prune(
      `${dataDir}/imports`,
      (_name, info) => now.getTime() - info.mtime!.getTime() > IMPORT_AGE_MS,
      removed,
    );
  });
  if (removed.count > 0) log?.({ event: "sweep_removed", ...removed });
  return removed.count;
}
