// The outer limits of one worker process. prlimit and uid switching exist on Linux only.

/** Address space the Blood runtime reserves beyond the run's own budget (T_AS_HEADROOM, frozen). */
export const AS_HEADROOM_MIB = 512;
const UID_BASE = 65532;

export type Limits = { readonly memoryBudgetMib: number; readonly outputBytes: number; readonly wallLimitS: number };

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

/** Kills every process left under the slot's uid, from inside that uid. */
export async function reapSlot(slot: number): Promise<void> {
  // Exit status is meaningless: the shell kills itself along with the rest.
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
}

/** A worker may write only its own `out/`: shared scratch directories are closed to it. */
export async function secureScratch(workDir: string): Promise<void> {
  for (const [path, mode] of [["/tmp", 0o700], ["/dev/shm", 0o700], [workDir, 0o711]] as const) {
    await Deno.chown(path, 0, 0);
    await Deno.chmod(path, mode);
  }
}
