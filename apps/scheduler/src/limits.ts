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

/**
 * One pass over `procDir`: who runs as `uid`, and whether a listed process was gone before it could be read.
 * Synchronous from the listing to the last read, and `found` is called as each one is seen: a chain of processes
 * that fork and exit lives milliseconds, and an asynchronous read of `/proc` takes longer than that.
 */
export function scanSlot(uid: number, procDir = "/proc", found?: (pid: number) => void): Scan {
  const pids: number[] = [];
  let vanished = false;
  for (const entry of Deno.readDirSync(procDir)) {
    if (!/^[0-9]+$/.test(entry.name)) continue;
    try {
      if (runsAs(Deno.readTextFileSync(`${procDir}/${entry.name}/status`), uid)) {
        pids.push(Number(entry.name));
        found?.(Number(entry.name));
      }
    } catch (e) {
      // Anything else means we cannot know, and must not say "empty".
      if (!isGone(e)) throw e;
      vanished = true;
    }
  }
  return { pids, vanished };
}

export const pidsRunningAs = (uid: number, procDir = "/proc"): readonly number[] => scanSlot(uid, procDir).pids;

export const CLEAN_SCANS = 3;

/**
 * How many clean scans in a row there are after this one; the slot is empty at CLEAN_SCANS. A scan that found a
 * process (which is then killed) or lost one while reading it proves nothing: what vanished may have left a child
 * that was not listed.
 */
export function cleanScans(before: number, scan: Scan): number {
  return scan.pids.length > 0 || scan.vanished ? 0 : before + 1;
}

/** Signals `pid` only while it still runs as `uid`, read just before, so a reused pid is never hit. */
export function signal(pid: number, uid: number, what: Deno.Signal, procDir = "/proc"): void {
  try {
    // Synchronous: nothing else runs between the check and the signal.
    if (runsAs(Deno.readTextFileSync(`${procDir}/${pid}/status`), uid)) Deno.kill(pid, what);
  } catch (e) {
    if (!isGone(e)) throw e;
  }
}

/**
 * Empties the slot from the root side and proves it; no helper runs as the slot uid, where the worker could stop it.
 * Every process is stopped the moment a scan sees it, round after round until one sees nothing new: a stopped process
 * cannot fork, which ends a fork race. Then all are killed. CLEAN_SCANS scans in a row that found nothing and lost
 * nothing mean empty. One deadline covers all of it: when it passes this throws and the slot stays closed.
 *
 * The number of processes is bounded by RLIMIT_NPROC 64, which `limitArgv` sets for everything run as the slot uid,
 * so the stopping rounds cannot be outrun by numbers.
 */
export async function reapSlot(slot: number, limitMs = 2000): Promise<void> {
  const uid = slotId(slot);
  const until = performance.now() + limitMs;
  const stopped = new Set<number>();
  let clean = 0;
  for (;;) {
    let news = 0;
    const scan = scanSlot(uid, "/proc", (pid) => {
      if (stopped.has(pid)) return;
      signal(pid, uid, "SIGSTOP");
      stopped.add(pid);
      news++;
    });
    clean = cleanScans(clean, scan);
    if (clean === CLEAN_SCANS) return;
    if (performance.now() >= until) throw new Error(`slot ${slot} is not proven empty: ${scan.pids.length} processes`);
    if (news > 0) continue;
    for (const pid of scan.pids) signal(pid, uid, "SIGKILL");
    stopped.clear();
    await new Promise((done) => setTimeout(done, scan.pids.length > 0 ? 10 : 1));
  }
}

/** A worker may write only its own `out/`: shared scratch directories are closed to it. */
export async function secureScratch(workDir: string): Promise<void> {
  for (const [path, mode] of [["/tmp", 0o700], ["/dev/shm", 0o700], [workDir, 0o711]] as const) {
    await Deno.chown(path, 0, 0);
    await Deno.chmod(path, mode);
  }
}
