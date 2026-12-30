// The scheduler process: one owner of the queue, one child process per attempt.
import { fingerprint } from "@bstudio/domain-core/base";
import { connect, loadConfig, type Log, makeLog, migrationsPresent, removeLive } from "@bstudio/server-kit";
import { claim, freeMib, recover } from "./claim.ts";
import { cleanLive } from "./live.ts";
import { abandon, commit } from "./commit.ts";
import type { Checkpoint } from "./crash.ts";
import { engineMemoryMib, registerEngines } from "./engines.ts";
import { claimExport, resetExports, runExport } from "./exporter.ts";
import { reapSlot, secureScratch } from "./limits.ts";
import { acquireLock, watchLock } from "./lock.ts";
import { runOnce } from "./maintenance.ts";
import { type Claim, type Deps, OOM_EVENTS_PATH, POLL_MS, SlotNotEmpty, supervise } from "./supervisor.ts";

const MIGRATIONS = new URL("../../../database/migrations", import.meta.url).pathname;
/** Memory of the engine container kept for the scheduler itself. */
const RESERVED_MIB = 512;
const MAINTENANCE_MS = 60 * 60 * 1000;
const LIVE_LINGER_MS = 2000;
const LIVE_CLEAN_MS = 10_000;

const sleep = (ms: number) => new Promise((done) => setTimeout(done, ms));

async function logFailure(log: Log, e: unknown, attemptId?: string): Promise<void> {
  const message = e instanceof Error ? e.message : String(e);
  log({ event: "internal_error", fingerprint: await fingerprint(message), attempt_id: attemptId });
}

/** Supervises and commits one attempt. False when its slot must not be used again. */
async function runAttempt(job: Claim, deps: Deps): Promise<boolean> {
  try {
    const result = await supervise(job, deps);
    deps.checkpoint("C02");
    await commit(job.attemptId, result, deps);
    // A moment later, so that an open stream still gets the last frame of the finished run.
    setTimeout(() => removeLive(deps.config.dataDir, job.attemptId).catch(() => {}), LIVE_LINGER_MS);
    return true;
  } catch (e) {
    await logFailure(deps.log, e, job.attemptId);
    let usable = !(e instanceof SlotNotEmpty); // `supervise` has logged that one
    if (usable) {
      usable = await reapSlot(deps.slot).then(() => true, async (again) => {
        await logFailure(deps.log, again, job.attemptId);
        return false;
      });
    }
    try {
      await abandon(job.attemptId, deps); // stores none of its files
    } catch (again) {
      await logFailure(deps.log, again, job.attemptId);
      Deno.exit(1); // the restart rule ends it
    }
    return usable;
  }
}

export async function main(env: Record<string, string>, checkpoint: Checkpoint): Promise<never> {
  Deno.addSignalListener("SIGTERM", () => Deno.exit(0));
  const loaded = loadConfig(env);
  if (!loaded.ok) {
    console.error(loaded.error.message);
    Deno.exit(2);
  }
  const config = loaded.value;
  const log = makeLog({ service: "engine", version: config.appVersion, level: config.logLevel });
  const sql = connect(config.databaseUrl);

  const lock = await acquireLock(sql);
  if (lock === null) Deno.exit(3);
  const lost = async (e: unknown): Promise<never> => {
    log({ event: "scheduler_lock_lost", code: String((e as { code?: string }).code ?? "unknown") });
    await sleep(0);
    Deno.exit(1);
  };
  watchLock(lock, log, () => Deno.exit(1));

  while (!await migrationsPresent(sql, MIGRATIONS)) await sleep(POLL_MS);
  const interrupted = await recover(lock).catch(lost);
  await resetExports(sql);
  for await (const entry of Deno.readDir(config.workDir)) {
    await Deno.remove(`${config.workDir}/${entry.name}`, { recursive: true });
  }
  await secureScratch(config.workDir);
  await reapSlot(0);
  await reapSlot(1);
  const engines = await registerEngines(config, { log });
  const totalMib = await engineMemoryMib() - RESERVED_MIB;
  log({ event: "scheduler_started", slots: config.slots, budget_mib: totalMib, interrupted_count: interrupted });

  const deps = { sql, config, log, engines, checkpoint, pollMs: POLL_MS, oomEventsPath: OOM_EVENTS_PATH };
  const maintain = () => runOnce(deps).catch((e) => logFailure(log, e));
  await maintain();
  setInterval(maintain, MAINTENANCE_MS);
  setInterval(() => cleanLive(sql, config.dataDir).catch((e) => logFailure(log, e)), LIVE_CLEAN_MS);

  // One export at a time, beside the runs.
  (async () => {
    for (;;) {
      try {
        const id = await claimExport(sql);
        if (id !== null) {
          await runExport(id, deps);
          continue;
        }
      } catch (e) {
        await logFailure(log, e);
      }
      await sleep(POLL_MS);
    }
  })();

  /** Budget held by each busy slot. */
  const busy = new Map<number, number>();
  /** Slots that could not be emptied: busy until a later try finds them empty. */
  const dirty = new Set<number>();
  for (;;) {
    for (const slot of dirty) {
      if (await reapSlot(slot, 200).then(() => true, () => false)) {
        log({ event: "step", step: "slot_emptied" });
        dirty.delete(slot);
        busy.delete(slot);
      }
    }
    for (let slot = 0; slot < config.slots; slot++) {
      if (busy.has(slot)) continue;
      const job = await claim(lock, engines, freeMib(totalMib, [...busy.values()]), totalMib, log).catch(lost);
      if (job === null) break;
      log({ event: "step", step: "claim", attempt_id: job.attemptId });
      checkpoint("C01");
      busy.set(slot, job.memoryBudgetMib);
      runAttempt(job, { ...deps, slot }).then((usable) => {
        if (usable) busy.delete(slot);
        else dirty.add(slot);
      });
    }
    await sleep(POLL_MS);
  }
}

if (import.meta.main) await main(Deno.env.toObject(), () => {});
