// The outer limits of one worker process. prlimit and uid switching exist on Linux only.

/** Address space the Blood runtime reserves beyond the run's own budget (T_AS_HEADROOM, frozen). */
export const AS_HEADROOM_MIB = 512;
const UID_BASE = 65532;

export type Limits = { readonly memoryBudgetMib: number; readonly outputBytes: number; readonly wallLimitS: number };

/**
 * `--fsize` bounds one file and the supervisor counts the files it can see in `out/`. Known limit: space held by
 * files that were unlinked but are still open is in neither; it is freed when the slot is reaped.
 */
export function limitArgv(l: Limits, command: readonly string[]): string[] {
  const as = (l.memoryBudgetMib + AS_HEADROOM_MIB) * 1048576;
  const cpu = l.wallLimitS + 10; // the soft limit sends SIGXCPU before the hard limit kills
  return [
    "/usr/bin/prlimit",
    `--as=${as}:${as}`,
    `--fsize=${l.outputBytes}:${l.outputBytes}`,
    `--cpu=${cpu}:${cpu + 5}`,
    "--nproc=64:64",
    "--core=0:0",
    "--",
    ...command,
  ];
}

export const slotId = (slot: number): number => UID_BASE + slot;

export function spawnOptions(slot: number, cwd: string): Deno.CommandOptions {
  return {
    cwd,
    clearEnv: true,
    env: {},
    uid: slotId(slot),
    gid: slotId(slot),
    stdin: "piped",
    stdout: "piped",
    stderr: "piped",
  };
}

/**
 * True when a `/proc/<pid>/status` text is a process that can still run as `uid`: its real, effective, saved or
 * filesystem uid. A zombie with no other thread cannot run; a zombie leader with live threads can.
 */
export function runsAs(status: string, uid: number): boolean {
  const ids = /^Uid:\s+([0-9]+)\s+([0-9]+)\s+([0-9]+)\s+([0-9]+)$/m.exec(status);
  if (ids === null || !ids.slice(1).some((id) => Number(id) === uid)) return false;
  const dead = /^State:\s+[ZX]/m.test(status);
  return !dead || Number(/^Threads:\s+([0-9]+)$/m.exec(status)?.[1] ?? 1) > 1;
}

/**
 * A file of `/proc` goes with its process: not found before the open, ESRCH when the process is reaped between the
 * open and the read. ESRCH has no error class and no `code` in Deno: only the message tells it.
 */
export function isGone(e: unknown): boolean {
  return e instanceof Deno.errors.NotFound || (e as Error).message.includes("(os error 3)");
}

/** Every process under `procDir` that runs as `uid`. */
export async function pidsRunningAs(uid: number, procDir = "/proc"): Promise<number[]> {
  const pids: number[] = [];
  for await (const entry of Deno.readDir(procDir)) {
    if (!/^[0-9]+$/.test(entry.name)) continue;
    try {
      if (runsAs(await Deno.readTextFile(`${procDir}/${entry.name}/status`), uid)) pids.push(Number(entry.name));
    } catch (e) {
      // The process ended while we looked. Anything else means we cannot know, and must not say "empty".
      if (!isGone(e)) throw e;
    }
  }
  return pids;
}

/**
 * Kills every process of the slot from outside it (the scheduler has CAP_KILL; a shell run as the slot uid could be
 * killed or out-forked by the worker). Throws when the slot is still not empty after `limitMs`.
 */
export async function reapSlot(slot: number, limitMs = 2000): Promise<void> {
  const until = performance.now() + limitMs;
  for (;;) {
    const pids = await pidsRunningAs(slotId(slot));
    if (pids.length === 0) return;
    if (performance.now() >= until) throw new Error(`slot ${slot} still has ${pids.length} processes`);
    for (const pid of pids) {
      try {
        Deno.kill(pid, "SIGKILL");
      } catch (e) {
        if (!(e instanceof Deno.errors.NotFound)) throw e;
      }
    }
    await new Promise((done) => setTimeout(done, 10));
  }
}

/** A worker may write only its own `out/`: shared scratch directories are closed to it. */
export async function secureScratch(workDir: string): Promise<void> {
  for (const [path, mode] of [["/tmp", 0o700], ["/dev/shm", 0o700], [workDir, 0o711]] as const) {
    await Deno.chown(path, 0, 0);
    await Deno.chmod(path, mode);
  }
}
