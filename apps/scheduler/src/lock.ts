// One scheduler per database: a session advisory lock held on its own connection.
import type { Log, Sql } from "@bstudio/server-kit";

export type LockConn = Awaited<ReturnType<Sql["reserve"]>>;

/** The reserved connection that holds lock (42001, 1), or null when another scheduler holds it. */
export async function acquireLock(sql: Sql): Promise<LockConn | null> {
  const lock = await sql.reserve();
  const [{ held }] = await lock<{ held: boolean }[]>`select pg_try_advisory_lock(42001, 1) as held`;
  if (held) return lock;
  lock.release();
  return null;
}

/** Asks the lock connection every `everyMs`; the first error is reported once. Returns a stop function. */
export function watchLock(lock: LockConn, log: Log, onLost: () => void, everyMs = 1000): () => void {
  let stopped = false;
  let timer: ReturnType<typeof setTimeout> | undefined;
  const beat = async () => {
    try {
      await lock`select 1`;
    } catch (e) {
      if (stopped) return;
      log({ event: "scheduler_lock_lost", code: String((e as { code?: string }).code ?? "unknown") });
      onLost();
      return;
    }
    if (!stopped) timer = setTimeout(beat, everyMs);
  };
  timer = setTimeout(beat, everyMs);
  return () => {
    stopped = true;
    clearTimeout(timer);
  };
}
