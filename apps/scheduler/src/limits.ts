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

export type Scan = { readonly pids: readonly number[]; readonly vanished: boolean };

/** One pass over `procDir`: who runs as `uid`, and whether a listed process was gone before it could be read. */
export async function scanSlot(uid: number, procDir = "/proc"): Promise<Scan> {
  const pids: number[] = [];
  let vanished = false;
  for await (const entry of Deno.readDir(procDir)) {
    if (!/^[0-9]+$/.test(entry.name)) continue;
    try {
      if (runsAs(await Deno.readTextFile(`${procDir}/${entry.name}/status`), uid)) pids.push(Number(entry.name));
    } catch (e) {
      // Anything else means we cannot know, and must not say "empty".
      if (!isGone(e)) throw e;
      vanished = true;
    }
  }
  return { pids, vanished };
}

export const pidsRunningAs = async (uid: number, procDir = "/proc"): Promise<readonly number[]> =>
  (await scanSlot(uid, procDir)).pids;

export const CLEAN_SCANS = 3;

/**
 * How many clean scans in a row there are after this one; the slot is empty at CLEAN_SCANS. A scan that found a
 * process (which is then killed) or lost one while reading it proves nothing: what vanished may have left a child
 * that was not listed.
 */
export function cleanScans(before: number, scan: Scan): number {
  return scan.pids.length > 0 || scan.vanished ? 0 : before + 1;
}

/**
 * `kill(-1)` from inside the slot uid. The kernel holds the task list while it delivers it, so no fork slips past,
 * even a chain that forks and exits faster than `/proc` can be listed. The worker can kill this shell first, so it
 * proves nothing: the scans do.
 */
async function killAsSlot(slot: number): Promise<void> {
  try {
    await new Deno.Command("/bin/sh", {
      args: ["-c", "kill -KILL -1"],
      clearEnv: true,
      env: {},
      uid: slotId(slot),
      gid: slotId(slot),
      stdin: "null",
      stdout: "null",
      stderr: "null",
    }).output();
  } catch {
    // the scans decide
  }
}

/**
 * Empties the slot and proves it: CLEAN_SCANS scans in a row, a pause between them, that found nothing and lost
 * nothing. Throws when that cannot be had within `limitMs`; the slot then stays closed.
 *
 * Why this is enough against a process that forks during a scan: the uid runs under RLIMIT_NPROC 64 (`limitArgv`),
 * so it cannot outrun the kills with numbers; `killAsSlot` takes all of them at once; and a survivor would have to
 * be missed by three listings in a row.
 */
export async function reapSlot(slot: number, limitMs = 2000): Promise<void> {
  const until = performance.now() + limitMs;
  await killAsSlot(slot);
  let clean = 0;
  for (;;) {
    const scan = await scanSlot(slotId(slot));
    clean = cleanScans(clean, scan);
    if (clean === CLEAN_SCANS) return;
    if (clean === 0 && performance.now() >= until) {
      throw new Error(`slot ${slot} is not proven empty: ${scan.pids.length} processes`);
    }
    for (const pid of scan.pids) {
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
